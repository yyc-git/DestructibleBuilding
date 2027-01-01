import * as THREE from "three";
import { DEFAULTS } from "../ik/params";
import { smoothstep } from "../ik/math";
import type { AimDescriptor } from "../ik/aim";

export const AIM_HUD = {
  ringSize: DEFAULTS.aimRingSize,
  soleSize: 1,
  ringRenderOrder: DEFAULTS.aimRingRenderOrder,
  soleRenderOrder: DEFAULTS.aimSoleRenderOrder,
  soleScaleX: DEFAULTS.aimSoleScaleX,
  soleScaleY: DEFAULTS.aimSoleScaleY,
  fallbackWidth: DEFAULTS.aimFallbackWidth,
  fallbackHeight: DEFAULTS.aimFallbackHeight,
  toneBase: 5634273,
  toneMid: 16766043,
  toneHigh: 16747826,
  toneDanger: 16728886,
  soleTint: 15859711,
  soleDangerBlend: 0.058,
  soleBlend: 0.3,
} as const;

const RING_VERTEX = `
      varying vec2 pt;
      void main(){
        pt=position.xy;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`;

const RING_FRAGMENT = `
      varying vec2 pt;
      uniform vec3 tone;
      uniform float power,danger;
      float band(float d, float width, float px){
        return 1.-smoothstep(width-px*.6,width+px*.6,abs(d));
      }
      void main(){
        vec2 q=abs(pt);
        float radius=length(pt);
        float px=clamp(fwidth(radius),.0025,.075);
        float d=radius-1.;
        if(d>.185 || d<-.21)discard;
        // Four open strokes, slim at the diagonals and bolder at the sides.
        float mid=min(q.x,q.y);
        float arc=smoothstep(.079-px*.6,.079+px*.6,mid);
        float shoulder=1.-smoothstep(.31,.33+px,mid);
        float w=mix(max(.004,px*.66),max(.012,px*1.14),shoulder);
        float rim=arc*band(d,w,px);
        float key=arc*band(d,w+px*1.08,px);
        float guide=band(d+.054,max(.0025,.49*px),px)*arc*shoulder;
        // Two short radial ticks and a small lower index.
        vec2 p=vec2(max(q.x,q.y),mid);
        float tick=band(p.x-.989,.057,px)*band(p.y,max(.01,.85*px),px);
        tick*=1.-step(.78,pt.y);
        float tickKey=band(p.x-.989,.057+px,px)*band(p.y,max(.01,.85*px)+px,px);
        tickKey*=1.-step(.78,pt.y);
        // Point the open chevron in the direction of the step.
        float tip=pt.y+.84*q.x-1.104;
        float nose=band(tip,max(.017,px*1.08),px)*(1.-smoothstep(.111,.119+px,q.x));
        float noseKey=band(tip,max(.017,px*1.08)+1.6*px,px)*(1.-smoothstep(.111+px,.119+2.*px,q.x));
        // Charge climbs symmetrically from the heel to the toe. No strobing.
        float travel=atan(q.x,-pt.y)/3.14159265;
        float a=max(.002,px*.36);
        float fill=(1.-smoothstep(power-a,power+a,travel))*smoothstep(0.,.022,power);
        float back=band(d-.038,max(.011,px),px)*smoothstep(0.,.065,power);
        float charge=back*fill;
        float glow=exp2(-abs(d)*23.)*arc;
        float bright=max(max(tick,nose),max(charge,rim*(.83+.17*shoulder)));
        float cover=max(max(key,tickKey),max(noseKey,back));
        float alpha=max(max(cover*.68,bright),max(guide*.64,glow*(.22+.13*power)));
        if(alpha<.008)discard;
        vec3 ink=vec3(.005,.018,.039);
        vec3 color=mix(ink,tone,clamp(max(bright,guide*.64)+glow*.21,0.,1.));
        color=mix(color,mix(tone,vec3(1.),.55-.42*danger),max(nose,tick));
        gl_FragColor=vec4(color,alpha);
        #include <colorspace_fragment>
      }`;

const SOLE_TINT = new THREE.Color(AIM_HUD.soleTint);
const TONE_SCRATCH = new THREE.Color();
const TONE_MID = new THREE.Color(AIM_HUD.toneMid);
const TONE_HIGH = new THREE.Color(AIM_HUD.toneHigh);

// 返回值是共享可变 scratch，调用方须立即 copy，不可跨次保存。
export function aimTone(power: number, danger: boolean): THREE.Color {
  if (danger) return TONE_SCRATCH.setHex(AIM_HUD.toneDanger);
  return TONE_SCRATCH
    .setHex(AIM_HUD.toneBase)
    .lerp(TONE_MID, smoothstep(power, 0.015, 0.48))
    .lerp(TONE_HIGH, smoothstep(power, 0.48, 1));
}

function createFallbackTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = AIM_HUD.fallbackWidth;
  canvas.height = AIM_HUD.fallbackHeight;
  const e = canvas.getContext("2d")!;
  const t = new Path2D(
    "M98 26 C149 17 201 78 213 151 C225 218 195 264 199 340 C202 395 213 448 176 474 C157 489 111 494 86 479 C52 459 55 407 69 368 C90 310 73 281 46 221 C21 167 24 36 98 26 Z",
  );
  const n = (a: Path2D, r: string, l: number): void => {
    e.strokeStyle = r;
    e.lineWidth = l;
    e.stroke(a);
  };
  e.lineCap = "round";
  e.lineJoin = "round";
  const o = (a: string, r: string): void => {
    e.fillStyle = r;
    e.fill(new Path2D(a));
  };
  n(t, "rgba(3,13,29,.89)", 25);
  e.fillStyle = "rgba(6,19,38,.69)";
  e.fill(t);
  n(t, "#fff", 10);
  o("M58 124 Q65 63 101 53 Q142 54 171 111 L115 91 Z", "rgba(255,255,255,.96)");
  o("M54 147 L115 115 L185 138 L191 172 L120 150 L54 182 Z", "rgba(255,255,255,.81)");
  o("M59 205 L124 176 L192 197 L185 230 L129 212 L74 236 Z", "rgba(255,255,255,.65)");
  o("M86 257 L136 237 L180 252 L176 278 L140 268 L99 284 Z", "rgba(255,255,255,.45)");
  o("M141 290 L158 308 L140 326 L123 308 Z", "#fff");
  o("M105 343 L138 355 L173 341 L175 374 L135 392 L94 373 Z", "rgba(255,255,255,.65)");
  o("M86 398 L133 418 L177 397 Q184 461 136 462 Q78 466 86 398 Z", "rgba(255,255,255,.96)");
  const s = new THREE.CanvasTexture(canvas);
  s.colorSpace = THREE.SRGBColorSpace;
  s.anisotropy = 4;
  return s;
}

export interface AimHud {
  group: THREE.Group;
  ring: THREE.Mesh;
  ringGeometry: THREE.PlaneGeometry;
  ringMaterial: THREE.ShaderMaterial;
  soles: [THREE.Mesh, THREE.Mesh];
  soleGeometry: THREE.PlaneGeometry;
  fallback: THREE.Texture;
}

export function createAimHud(scene: THREE.Scene): AimHud {
  const group = new THREE.Group();
  group.name = "aim-hud";
  group.visible = false;

  const ringGeometry = new THREE.PlaneGeometry(AIM_HUD.ringSize, AIM_HUD.ringSize);
  const ringMaterial = new THREE.ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tone: { value: new THREE.Color() },
      power: { value: 0 },
      danger: { value: 0 },
    },
    vertexShader: RING_VERTEX,
    fragmentShader: RING_FRAGMENT,
  });
  const ring = new THREE.Mesh(ringGeometry, ringMaterial);
  ring.name = "aim-ring";
  ring.rotation.x = -Math.PI / 2;
  ring.renderOrder = AIM_HUD.ringRenderOrder;

  const fallback = createFallbackTexture();
  const soleGeometry = new THREE.PlaneGeometry(AIM_HUD.soleSize, AIM_HUD.soleSize);
  const makeSole = (m: number): THREE.Mesh => {
    const material = new THREE.MeshBasicMaterial({
      map: fallback,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(soleGeometry, material);
    mesh.name = `aim-sole-${m}`;
    mesh.rotation.x = -Math.PI / 2;
    mesh.renderOrder = AIM_HUD.soleRenderOrder;
    return mesh;
  };
  const soles: [THREE.Mesh, THREE.Mesh] = [makeSole(0), makeSole(1)];

  group.add(soles[0], soles[1], ring);
  scene.add(group);
  return { group, ring, ringGeometry, ringMaterial, soles, soleGeometry, fallback };
}

export function updateAimHud(hud: AimHud, d: AimDescriptor | null): void {
  if (!d) {
    hud.group.visible = false;
    return;
  }
  hud.group.visible = true;
  hud.group.position.copy(d.pos);
  hud.group.position.y += DEFAULTS.aimHeightOffset;
  hud.group.rotation.y = d.yaw;
  hud.ring.scale.setScalar(d.radius);

  const uniforms = hud.ringMaterial.uniforms;
  const tone = uniforms.tone.value as THREE.Color;
  uniforms.danger.value = Number(d.danger);
  uniforms.power.value = d.danger ? 0 : d.power;
  tone.copy(aimTone(d.power, d.danger));

  const f = Math.cos(d.yaw);
  const s = Math.sin(d.yaw);
  for (let m = 0; m < 2; m++) {
    const sole = hud.soles[m];
    sole.visible = !!d.both || m === d.foot;
    if (!sole.visible) continue;
    const material = sole.material as THREE.MeshBasicMaterial;
    material.color
      .copy(tone)
      .lerp(SOLE_TINT, d.danger ? AIM_HUD.soleDangerBlend : AIM_HUD.soleBlend);
    material.map = hud.fallback;
    let w = 0;
    let x = 0;
    sole.rotation.set(-Math.PI / 2, 0, 0, "YXZ");
    sole.scale.set(
      (m ? 1 : -1) * AIM_HUD.soleScaleX * d.h,
      AIM_HUD.soleScaleY * d.h,
      1,
    );
    if (d.both) {
      w += (d.both[m].x - d.both[1 - m].x) * 0.5;
      x += (d.both[m].z - d.both[1 - m].z) * 0.5;
    }
    sole.position.set(w * f - x * s, 0, w * s + x * f);
  }
  hud.ring.rotation.set(-Math.PI / 2, 0, 0, "YXZ");
}

export function disposeAimHud(hud: AimHud): void {
  hud.group.parent?.remove(hud.group);
  hud.ringGeometry.dispose();
  hud.ringMaterial.dispose();
  hud.soleGeometry.dispose();
  for (const sole of hud.soles) {
    (sole.material as THREE.MeshBasicMaterial).dispose();
  }
  hud.fallback.dispose();
}
