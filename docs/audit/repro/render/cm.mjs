import { Color, ColorManagement } from 'three';
const a = new Color('#6d9e48');
const b = new Color('#6d9e48').convertSRGBToLinear();
console.log(JSON.stringify({ enabled: ColorManagement.enabled, single: [a.r, a.g, a.b].map(v => +v.toFixed(4)), double: [b.r, b.g, b.b].map(v => +v.toFixed(4)), singleHex: a.getHexString(), doubleHexAsSRGB: b.getHexString() }));
