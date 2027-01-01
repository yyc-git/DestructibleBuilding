'use strict';


let mix2 = ((function(a, b){
  let h = 0x9e3779b9;
  const step = (h, part) => {
    h ^= part + 0x9e3779b9 + (h << 6) + (h >>> 2);
    h = Math.imul(h, 0x85ebca6b);
    h ^= h >>> 13;
    return h;
  };
  h = step(h, a);
  h = step(h, b);
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}));

let mix32 = ((function(a, b, c, d){
  let h = 0x9e3779b9;
  const step = (h, part) => {
    h ^= part + 0x9e3779b9 + (h << 6) + (h >>> 2);
    h = Math.imul(h, 0x85ebca6b);
    h ^= h >>> 13;
    return h;
  };
  h = step(h, a);
  h = step(h, b);
  h = step(h, c);
  h = step(h, d);
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}));

let positive = ((function(h){ return h & 0x7fffffff; }));

let lowBit = ((function(h){ return h & 1; }));

function unit2(seed, x, y, salt) {
  let h = positive(mix32(seed, x, y, salt));
  return h / 2147483647.0;
}

function unit3(seed, x, y, z) {
  let h = positive(mix32(seed, x, y, z));
  return h / 2147483647.0;
}

function hashInt(seed, x, y, salt) {
  return positive(mix32(seed, x, y, salt));
}

let fabs = ((function(x){ return Math.abs(x); }));

exports.mix2 = mix2;
exports.mix32 = mix32;
exports.positive = positive;
exports.lowBit = lowBit;
exports.unit2 = unit2;
exports.unit3 = unit3;
exports.hashInt = hashInt;
exports.fabs = fabs;
/* No side effect */
