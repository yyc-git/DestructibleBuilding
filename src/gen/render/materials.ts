/**
 * Vendor material table + `yn=Ro` cel/street shader port (Phase 2b, D3 已拍移植).
 *
 * 口径来源：v311 冻结快照（自研移植；回归基线见 test/fixtures/self-check.golden.json）
 *   split L163 Lp / L231-232 Ee uniforms (weather/weatherTime/horizonTint/celSun/dusk/night/
 *   softToon/neonCity/sakuraCity/blocksTex), L233-234 Pn/Jr blocksTex DataTexture,
 *   L620-621 m1/_6 look table, L622-626 Zp surface map, L206-229 Op weather overlay,
 *   L810-904 em street/toon fragment builder, L905-927 tm soft-toon fragment,
 *   L928-999 Ro shader patch, L1124 Lg / L1125 Rg / L1107 kg / L1082 dg neon mats,
 *   L1255 Ds texture helper, L1262 lb constructor mats (base mats + roof jpg maps).
 *
 * GLSL template-literal bodies are extracted verbatim by scripts/extract-gen-data.mjs into
 * src/gen/render/shaderSource.ts (split offsets in GLSL_PROVENANCE).
 *
 * License note: material metadata + shader source from the original bundle for internal
 * alignment verification (D3/D4). Derived in part from three.js (MIT License,
 * Copyright 2010-2024 Three.js Authors). Replace before public release.
 */
// branch-justification: ①look/type 字面量（asphalt/paving/lawn/leaf/marquee/tide/pane/oak/
//   car/skyline/water/surface 尺寸）是 vendor `_6`/`em`/`Op` 的冻结 shader 变体键；
//   ②改成配置表会与 split GLSL 偏移分叉、无法按 D3 移植口径逐段核对。
import {
  Color,
  DataTexture,
  DoubleSide,
  MathUtils,
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshPhongMaterial,
  NoColorSpace,
  RGBAFormat,
  RepeatWrapping,
  SRGBColorSpace,
  Texture,
  Vector3,
  Vector4,
  type Material,
} from "three";
import { GLSL } from "./shaderSource";
import type { AssetTextures } from "./loader";
import { R7 as initInteriorArt } from "../building/interiorArt";
import { ey as initShoji, r7 as initShopSigns } from "../building/signs";
import { createNeonMaterials } from "../geom/neon";
import { createJpAtlasMaterials, createJpMaterials } from "../geom/jp";
import { createPropMaterials } from "../building/props";

type UniformValue = { value: unknown };

/** Vendor `Lp`: weather/weatherTime/horizonTint base uniforms. */
const Lp = {
  weather: { value: new Vector4(0, 0, 0, 0) },
  weatherTime: { value: 0 },
  horizonTint: { value: new Color() },
};

/** Vendor `Fl` (c0[0].key 晴空): default celSun direction. */
const Fl = new Vector3(-100, 105, 86);

/** Vendor `B3=10`, `H6=4`, `Aa=B3*H6=40`: blocksTex size. */
export const BLOCKS_TEX_SIZE = 40;

/** Vendor `Pn`/`Jr`: 40x40 RGBA blocksTex (map demo keeps it all zero). */
export const blocksTexPixels = new Uint8Array(BLOCKS_TEX_SIZE * BLOCKS_TEX_SIZE * 4);
export const blocksTex = new DataTexture(blocksTexPixels, BLOCKS_TEX_SIZE, BLOCKS_TEX_SIZE, RGBAFormat);
blocksTex.needsUpdate = true;

/** Vendor `Ee`: shared uniforms assigned into every patched material (`Object.assign(r.uniforms, Ee)`). */
export const Ee: Record<string, UniformValue> = {
  ...Lp,
  celSun: { value: Fl },
  dusk: { value: 0 },
  night: { value: 0 },
  softToon: { value: 1 },
  neonCity: { value: 0 },
  sakuraCity: { value: 0 },
  blocksTex: { value: blocksTex },
};

/** Vendor `m1`: surface grid sizes for mip-free procedural texture mapping. */
export const SURFACE_SIZES: Record<string, number> = {
  redbrick: 2.85,
  stone: 3.72,
  concrete: 3.14,
  tile: 4.6,
  stucco: 2.8,
  brick: 2.94,
  paving: 5.5,
};

/** Vendor `_6(i)`: look name (marquee / tide / surface* / skyline / raw type / paint). */
export function lookOf(type: string): string {
  if (["lookout", "arcade", "skyTruss", "brackets", "pagoda"].includes(type)) return "marquee";
  if (type === "tide") return "tide";
  if (SURFACE_SIZES[type]) return "surface" + SURFACE_SIZES[type];
  if (["loft", "seaview", "tower", "apt"].includes(type)) return "skyline";
  if (["pane", "oak", "asphalt", "lawn", "leaf", "water", "car", "fracture"].includes(type)) return type;
  return "paint";
}

/** Vendor `Zp(i)`: world-space tiling map fragment replacement for surface looks. */
export function surfaceMapFragment(type: string): string {
  if (type === "asphalt") return "";
  const size = SURFACE_SIZES[type];
  if (!size) return "#include <map_fragment>";
  return `
    vec3 face=abs(cross(dFdx(vStreet),dFdy(vStreet)));
    vec2 meters=face.y>max(face.x,face.z)?vStreet.xz:vec2(face.z>face.x?vStreet.x:vStreet.z,vStreet.y);
    diffuseColor*=texture2D(map,meters/${size.toFixed(2)});
  `;
}

/** Vendor `Op(i)`: weather overlay fragment block for surface types. */
export function weatherOverlayFragment(type: string): string {
  const e =
    type === "asphalt"
      ? "(.21+.64*max(gutter,1.-smoothstep(4.5,5.2,away))+.39*roughness)*(1.-.91*tire)*(1.-.55*max(paint,center))"
      : type === "paving"
        ? ".76"
        : type === "lawn"
          ? ".91"
          : type === "leaf"
            ? ".72"
            : ".81";
  const t = [
    "asphalt",
    "paving",
    "lawn",
    "leaf",
    "car",
    "concrete",
    "tile",
    "stone",
    "brick",
    "fracture",
    "stucco",
    "redbrick",
  ].includes(type);
  return `
    if(weather.x>0.){
      ${type === "asphalt" ? "if(weather.z>.5){" + GLSL.wetAsphalt + "}" : ""}
      ${
        type === "paving"
          ? `
        if(weather.z>.5&&inside<.5){
          float wetness=grain(vStreet.xz*.7);
          float rim=1.-abs(dot(normal,normalize(vViewPosition)));
          outgoingLight*=vec3(.61,.71,.83);
          outgoingLight+=vec3(.23,.34,.43)*wetness*rim*(1.-night*.78);
        }`
          : ""
      }
      ${
        t
          ? `
        if(weather.w>.5 && n.y>.12 && inside<.5){
          float coat=smoothstep(.12,.93,n.y)*(1.-smoothstep(.74,1.,grain(vStreet.xz*2.45)));
          vec3 ice=vec3(.72,.86,1.07)*(.64+.32*visible)*(1.-.34*dusk-.76*night);
          ice+=vec3(.36,.078,.019)*dusk*visible;
          outgoingLight=mix(outgoingLight,ice,coat*clamp(${e},0.,.94));
        }`
          : ""
      }
      if(weather.y>.5){
        float distanceFog=smoothstep(4.,73.,length(cameraPosition-vStreet));
        float mist=1.-smoothstep(.45,12.,vStreet.y);
        outgoingLight=mix(outgoingLight,horizonTint,.53*distanceFog*mist*(1.-.82*inside));
      }
    }
  `;
}

/** Vendor `em(i)`: street surface fragment body (lit interior/cornice/look overlay). */
export function streetFragment(type: string): string {
  const e = lookOf(type);
  const t =
    type === "paving"
      ? GLSL.pavingSurface
      : (
          {
            fracture: GLSL.fractureSurface,
            oak: GLSL.oakSurface,
            lawn: GLSL.lawnSurface,
            pane: GLSL.paneSurface,
            skyline: GLSL.skylineSurface,
            asphalt: GLSL.asphaltSurface,
            water: GLSL.waterSurface,
            car: GLSL.carSurface,
          } as Record<string, string>
        )[e] || "";
  const neonWash =
    e === "paint" || (SURFACE_SIZES[type] !== undefined && type !== "paving")
      ? `
      if(neonCity*night>.5 && lot.r>.5 && sideDist>8.43 && vStreet.y<ceiling+1.3){
        // Emissive cornices wash the next floor and illuminate the reveals
        // below them. Read the current roof height to extinguish a lost floor.
        float alley=industrial(vStreet.xz);
        float y=fract((vStreet.y-.02)/3.6);
        float band=1.-smoothstep(.006,.29,min(y,1.-y));
        float span=abs(localPos.x)>abs(localPos.y)?localPos.y:localPos.x;
        float door=1.-smoothstep(1.8,5.7,abs(span));
        float low=1.-smoothstep(2.4,7.1,vStreet.y);
        float side=1.-smoothstep(8.96,11.84,sideDist);
        float tower=step(5.,lot.r);
        float beam=1.-smoothstep(.026,.85,abs(abs(span)-7.34));
        float metal=.24+dot(painted,vec3(.34,.36,.30));
        vec3 glow=neonHue(cell);
        vec3 key=mix(vec3(1.,.232,.025),vec3(.011,.787,1.),step(.51,hashBlock(cell+17.)));
        vec3 wash=glow*(.073+.44*band+.21*beam*tower)+vec3(.135,.032,.11)*low;
        wash+=vec3(1.52,.592,.074)*door*low*.29;
        vec3 dim=glow*(.016+.12*band)+key*(.018+.064*low+.21*door*low);
        // Streaks under the sill, panel seams and stains close to the gutter.
        vec2 facadeUV=vec2(span,vStreet.y);
        float streak=grain(facadeUV*vec2(2.6,.33));
        float soil=smoothstep(.34,.61,streak+.17*grain(facadeUV*6.));
        float seam=lineBand(abs(fract(.5+span/1.5)-.5),.009);
        float dirt=1.-alley*(.14*seam+.37*soil*(band+low*.51));
        outgoingLight*=mix(vec3(1.45,1.12,1.05),vec3(.65,.53,.53),alley)*dirt;
        outgoingLight+=mix(wash,dim,alley)*metal*side;
      }
    `
      : "";
  return `
    vec2 cell=streetCell(vStreet.xz);
    vec3 lot=readLot(cell);
    vec2 localPos=vStreet.xz-cellCenter(cell);
    float sideDist=max(abs(localPos.x),abs(localPos.y));
    float floorId=floor((vStreet.y+.04)/3.6);
    float ceiling=lot.r*3.6;
    float inside=(1.-smoothstep(8.4,9.04,sideDist))*step(.5,lot.r)*step(vStreet.y,ceiling-.013);
    float warmth=(1.-smoothstep(1.,6.55,length(vec2(localPos.x,abs(localPos.y)-4.))))*inside;
    vec3 fill=mix(vec3(.317,.3,.364),vec3(.381,.534,.779),n.y*.5+.5);
    fill+=vec3(.016,.043,.062)*(1.-abs(n.y));
    fill=mix(fill,vec3(.286,.255,.421)+.095*n.y,dusk);
    fill=mix(fill,vec3(.056,.084,.191)+vec3(.024,.041,.061)*n.y,night);
    float heightFade=smoothstep(0.,11.,vStreet.y);
    float streetOcclusion=(1.-.35*(1.-heightFade)*(1.-smoothstep(9.,13.,sideDist))*step(.5,lot.r));
    float trimShadow=1.-smoothstep(.0,.26,abs(fract((vStreet.y+.24)/3.6)-1.)*3.6);
    fill*=streetOcclusion*(1.-.196*trimShadow*(1.-abs(n.y)));
    float direction=.37*smoothstep(.008,.16,nd)+.32*smoothstep(.43,.65,nd)+.52*max(nd,0.);
    vec3 direct=mix(vec3(1.06,.884,.61),vec3(1.64,.671,.241),dusk);
    direct=mix(direct,vec3(.179,.204,.382),night);
    float lampPower=.42+.45*dusk+.79*night;
    vec3 lampGold=vec3(1.245,.647,.264);
    vec3 interior=vec3(.305,.224,.177)*inside+lampGold*(.18+.566*warmth)*inside;
    fill+=interior*lampPower;
    // Pools of light belong to the two corner lamps of this block.
    if(vStreet.y<5.6 && sideDist>6. && dusk+night>0.){
      vec2 delta=vec2(11.11,9.13);
      float strength=mod(lot.b,2.)*max(0.,1.-length(localPos+delta)/5.8)+step(1.5,lot.b)*max(0.,1.-length(localPos-delta)/5.8);
      float entrance=step(.5,lot.r)*(1.-smoothstep(1.7,5.9,length(vec2(localPos.x,abs(localPos.y)-9.45))));
      fill+=lampGold*(night+.45*dusk)*(.72*entrance+1.92*strength*strength)*(1.-smoothstep(2.6,5.6,vStreet.y));
    }
    vec3 painted=max(vec3(0.),mix(vec3(dot(base,vec3(.21,.72,.07))),base,1.084));
    outgoingLight=painted*(fill+direct*direction*visible)+vec3(.004,.007,.017)+totalEmissiveRadiance;
    ${neonWash}
    ${t}
    ${
      e === "marquee"
        ? `
      float trimLit=smoothstep(1.05,1.8,max(base.r,base.b));
      float lampLit=1.-smoothstep(.01,.045,distance(base,vec3(1.,.434,.117)));
      float gallery=1.-smoothstep(.01,.045,distance(base,vec3(.093,.597,.863)));
      outgoingLight+=base*(.33*trimLit+.71*lampLit+.63*gallery)*(.09+.52*dusk+night);
    `
        : ""
    }
    ${
      e === "tide"
        ? `
      vec2 paver=vStreet.xz/vec2(1.2,.6);
      paver.x+=mod(floor(paver.y),2.)*.5;
      vec2 edge=abs(fract(paver+.5)-.5);
      float mortar=max(lineBand(edge.x,.005),lineBand(edge.y,.012));
      float stone=.93+.093*hashBlock(floor(paver))+.09*(grain(vStreet.xz*26.)-.5)-.29*mortar;
      float paving=(1.-smoothstep(.066,.09,vStreet.y))*smoothstep(.91,.99,n.y);
      outgoingLight*=mix(1.,stone,paving*(1.-smoothstep(23.,66.,length(cameraPosition-vStreet))));
      // Match the Blender palette in linear space. Only illuminated trim,
      // light bulbs and selected hotel windows glow, including as they fall.
      float bulbs=1.-smoothstep(.005,.025,length(base-vec3(1.)));
      float gold=1.-smoothstep(.005,.025,length(base-vec3(1.,.503,.017)));
      float windowLit=1.-smoothstep(.005,.025,length(base-vec3(.939,.509,.216)));
      float strip=1.-smoothstep(.005,.025,length(base-vec3(0.,.402,.397)));
      float lit=bulbs+gold*.8+windowLit*.72+strip*.38;
      outgoingLight+=base*lit*(.42*dusk+1.55*night);
    `
        : ""
    }
    ${
      type === "leaf"
        ? `
      float canopyLight=pow(clamp(dot(n,normalize(L+vec3(.0,.71,.0)))*.48+.52,.0,1.),2.);
      vec2 foliage=vStreet.xy+vec2(.81,.46)*vStreet.z;
      float patches=grain(foliage*5.)+.35*grain(foliage*16.);
      float glint=smoothstep(.72,.767,patches);
      outgoingLight*=.81+glint*.37;
      outgoingLight+=base*vec3(.59,.53,.23)*canopyLight*(.43+.57*visible)*(1.-night)*(.65+glint);
    `
        : ""
    }
  `;
}

/** Vendor `tm(n, o)`: soft-toon fragment body for character/avatar toon materials. */
export function softToonFragment(face: boolean, hair: boolean): string {
  const i = face;
  const e = hair;
  return `
    vec3 keyDir=normalize(mat3(viewMatrix)*celSun);
    vec3 eyeDir=normalize(vViewPosition);
    float nd=dot(normal,keyDir);
    float visibility=getShadowMask();
    float band=smoothstep(-toonWidth, toonWidth, nd+toonShift);
    float lit=band*(.22+.78*visibility);
    vec3 shadow=mix(vec3(.64,.60,.77),vec3(.82,.71,.77),${i ? "1." : "0."});
    shadow*=mix(vec3(1.),clamp(toonTint,vec3(.42),vec3(1.08)),.24);
    vec3 light=mix(shadow,vec3(1.12,1.06,1.09),lit);
    light*=mix(vec3(1.),vec3(1.12,.82,.81),dusk);
    light*=mix(vec3(1.),vec3(.48,.55,.83),night);
    #ifdef USE_FOG
      light=mix(light,vec3(.82,.84,.97)*(1.-.4*night),weather.x*.45);
    #endif
    vec3 pigment=diffuseColor.rgb;
    float edge=pow(clamp(1.-abs(dot(normal,eyeDir)),0.,1.),3.);
    vec3 rim=mix(vec3(.88,.84,1.),vec3(.5,.62,.95),night);
    float sheen=edge*(.065+.25*smoothstep(-.4,.65,nd))*(.6+.4*visibility);
    outgoingLight=pigment*light+vec3(.013,.011,.022)*(1.-.58*night)+totalEmissiveRadiance;
    outgoingLight+=rim*sheen*${i ? ".44" : "1."};
    ${
      e
        ? "outgoingLight+=vec3(.075,.064,.108)*smoothstep(.77,.98,dot(normal,normalize(keyDir+eyeDir)))*visibility;"
        : ""
    }
  `;
}

interface MaterialExt {
  isMeshBasicMaterial?: boolean;
  isMeshStandardMaterial?: boolean;
  isMeshLambertMaterial?: boolean;
  isMeshPhongMaterial?: boolean;
  name: string;
  userData: Record<string, unknown> & { look?: string; toon?: { tint?: number[]; toony?: number; shift?: number } };
  customProgramCacheKey: () => string;
  onBeforeCompile: (shader: unknown) => void;
}

/** Mutable uniforms bag used by `Ro` (three's WebGLProgramParametersWithUniforms.uniforms). */
type UniformsBag = Record<string, UniformValue>;

interface ShaderParams {
  uniforms: UniformsBag;
  vertexShader: string;
  fragmentShader: string;
}

/**
 * Vendor `Ro(i, e=false, t=null)` = exported `yn`: cel/street shader patch.
 * `e` = toon mode (adds softToon/toonWidth/toonShift/toonTint); `t` = giantVisibility
 * (only applied to MeshBasicMaterial, used by the park/giant view in the old demo).
 * r159: all replaced chunks (`map_fragment`, `opaque_fragment`, `shadowmap_pars_fragment`,
 * `project_vertex`, `fog_fragment`, `color_vertex`) exist in three@0.159.0.
 */
export function patchMaterial(material: Material, toon = false, giantVisibility: unknown = null): void {
  const mat = material as unknown as MaterialExt;
  const s = !!giantVisibility && !!mat.isMeshBasicMaterial;
  if (
    !s &&
    !mat.isMeshStandardMaterial &&
    !mat.isMeshLambertMaterial &&
    !mat.isMeshPhongMaterial
  ) {
    return;
  }
  const n = toon && /face|mouth|eyes?|skin|head|顔|肌|目|瞳/i.test(mat.name);
  const o = toon && /hair|髪|bangs/i.test(mat.name);
  const a = mat.userData.look || "prop";
  mat.customProgramCacheKey = () => ["cel", toon, n, o, lookOf(a), !!giantVisibility].join("_");
  mat.onBeforeCompile = (shader: unknown) => {
    const r = shader as ShaderParams;
    const uniforms = r.uniforms;
    if (giantVisibility) {
      uniforms.giantVisibility = { value: giantVisibility };
      r.vertexShader = `varying float parkHeight;
` +
        r.vertexShader.replace(
          "#include <project_vertex>",
          `
        #include <project_vertex>
        parkHeight=(modelMatrix*vec4(transformed,1.)).y;
      `,
        );
      r.fragmentShader = `varying float parkHeight;uniform float giantVisibility;
` +
        r.fragmentShader.replace(
          "#include <fog_fragment>",
          `
        if(giantVisibility>1.5){
          gl_FragColor.a*=1.-.94*smoothstep(4.5,16.,parkHeight);
          if(gl_FragColor.a<.015)discard;
        }
        #ifdef USE_FOG
          vec3 beforeFog=gl_FragColor.rgb;
          #include <fog_fragment>
          float retain=1./(1.+.96*giantVisibility*fogFactor*fogFactor);
          gl_FragColor.rgb=mix(beforeFog,gl_FragColor.rgb,retain);
        #endif`,
        );
    }
    if (s) return;
    Object.assign(uniforms, Ee);
    if (toon) {
      const f = mat.userData.toon;
      const u = new Color();
      if (f != null && f.tint) u.fromArray(f.tint);
      uniforms.toonTint = { value: u };
      uniforms.toonWidth = {
        value: MathUtils.clamp(1 - (f?.toony ?? 0.8), 0.12, 0.37) + (n ? 0.18 : 0.03),
      };
      uniforms.toonShift = {
        value: MathUtils.clamp(f?.shift ?? 0, -0.13, 0.17) + (n ? 0.29 : 0.08),
      };
      r.fragmentShader =
        `uniform float softToon,toonWidth,toonShift;uniform vec3 toonTint;
` + r.fragmentShader;
    }
    const l = `uniform float dusk,night,weatherTime;uniform vec4 weather;uniform vec3 horizonTint;
`;
    if (!toon) {
      r.vertexShader =
        `varying vec3 vStreet; varying vec2 vPane; varying vec3 vBay;
` +
        r.vertexShader.replace(
          "#include <project_vertex>",
          `
        #include <project_vertex>
        vec4 pos=vec4(transformed,1.);
        #ifdef USE_INSTANCING
          pos=instanceMatrix*pos;
        #endif
        vStreet=(modelMatrix*pos).xyz;
        vPane=uv;
        #ifdef USE_INSTANCING
          vBay=instanceMatrix[3].xyz;
        #else
          vBay=vStreet;
        #endif
      `,
        );
      r.fragmentShader =
        GLSL.windowPrelude +
        r.fragmentShader.replace("#include <map_fragment>", surfaceMapFragment(a));
    }
    r.fragmentShader = l + r.fragmentShader;
    r.fragmentShader = r.fragmentShader.replace(
      "#include <shadowmap_pars_fragment>",
      `#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
uniform vec3 celSun;`,
    );
    const c = `
      float visibility=getShadowMask();
      vec3 keyDir=normalize(mat3(viewMatrix)*celSun);
      float nd=dot(normal,keyDir);
      float band=smoothstep(-.14,-.06,nd);
      float sun=smoothstep(.52,.62,nd);
      vec3 tone=mix(vec3(.545,.526,.758),vec3(.98,.93,1.01),band)+vec3(.215,.132,.069)*sun;
      ${n ? "tone=mix(tone,vec3(1.15,1.045,1.025),.73);" : ""}
      tone*=mix(vec3(.67,.736,.922),vec3(1.),visibility);
      ${n ? "tone=mix(tone,vec3(1.19,1.08,1.02),.62);" : ""}
      tone*=mix(vec3(1.),vec3(1.121,.868,.843),dusk);
      tone*=mix(vec3(1.),vec3(.531,.596,.872),night);
      #ifdef USE_FOG
        // Studio portraits have no fog. Keep their neutral lighting intact.
        vec3 soft=mix(vec3(.94,.984,1.05),vec3(.74,.854,.99),weather.z);
        tone=mix(tone,soft*mix(vec3(1.),vec3(.54,.62,.88),night),weather.x*${n ? ".21" : ".47"});
      #endif
      float fres=1.-abs(dot(normal,normalize(vViewPosition)));
      float rim=smoothstep(.56,.79,fres)*(.23+.77*max(nd,0.));
      vec3 base=diffuseColor.rgb;
      base=mix(vec3(dot(base,vec3(.21,.72,.07))),base,1.09);
      outgoingLight=max(vec3(0.),base)*tone+vec3(.009,.007,.017)+totalEmissiveRadiance;
      outgoingLight+=rim*mix(vec3(.58,.382,.25),vec3(.247,.451,.88),night)*${n ? ".42" : "1."}*(.48+.52*visibility);
      ${
        o
          ? "float glint=smoothstep(.86,.91,dot(normal,normalize(keyDir+.86*normalize(vViewPosition))));outgoingLight+=glint*vec3(.141,.103,.136)*visibility;"
          : ""
      }
    `;
    const d = `
      vec3 base=diffuseColor.rgb;
      vec3 n=normalize(normal*mat3(viewMatrix));
      vec3 L=normalize(celSun);
      float nd=dot(n,L);
      float visible=getShadowMask();
      ${streetFragment(a).replace("outgoingLight=painted", GLSL.weatherBlock + "outgoingLight=painted")}
      ${weatherOverlayFragment(a)}
      ${
        mat.isMeshPhongMaterial
          ? `
        vec3 reflection=reflect(-normalize(vViewPosition),normal)*mat3(viewMatrix);
        float facing=1.-abs(dot(normal,normalize(vViewPosition)));
        vec3 skyTint=mix(vec3(.035,.104,.168),vec3(.264,.563,.824),smoothstep(-.11,.48,reflection.y));
        outgoingLight=mix(outgoingLight,skyTint*(1.-night*.82),.39+.45*facing*facing);`
          : ""
      }
    `;
    const h = toon ? `if(softToon>.5){${softToonFragment(n, o)}}else{${c}}` : d;
    r.fragmentShader = r.fragmentShader.replace(
      "#include <opaque_fragment>",
      h +
        `
#include <opaque_fragment>`,
    );
  };
}

/**
 * Vendor `pf(i)`: MeshBasicMaterial with map + atlasRect UV patch (used by neon webp and
 * jp plate materials). The `atlasRect` attribute is supplied by Y3() geometry clones.
 */
export function atlasMaterial(map?: Texture): MeshBasicMaterial {
  const material = new MeshBasicMaterial({ map });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader =
      `attribute vec4 atlasRect;
` +
      shader.vertexShader.replace(
        "#include <uv_vertex>",
        `#include <uv_vertex>
  vMapUv=atlasRect.xy+uv*atlasRect.zw;`,
      );
  };
  return material;
}

/** Vendor `Ds(i, e=1, t=1)`: repeat-wrapped SRGB jpg map (loft/seaview/paving etc.). */
export function createTextureMap(
  name: string,
  repeatX = 1,
  repeatY = 1,
  textures?: AssetTextures,
): Texture | undefined {
  const texture = textures?.map(name, repeatX, repeatY);
  if (!texture) return undefined;
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.repeat.set(repeatX, repeatY);
  texture.anisotropy = 4;
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/** Vendor `lb` constructor material table (`this.mats`), in declaration order. */
export function createMaterials(textures?: AssetTextures): Record<string, Material> {
  const map = (name: string, x = 1, y = 1) => createTextureMap(name, x, y, textures);
  const mats: Record<string, Material> = {
    tide: new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }),
    trim: new MeshLambertMaterial(),
    arch: new MeshLambertMaterial(),
    pane: new MeshLambertMaterial({ transparent: true, depthWrite: false, side: DoubleSide }),
    asphalt: new MeshLambertMaterial(),
    water: new MeshLambertMaterial(),
    oak: new MeshLambertMaterial(),
    loft: new MeshLambertMaterial({ map: map("loft", 2, 4) }),
    seaview: new MeshLambertMaterial({ map: map("seaview", 2, 4) }),
    wall: new MeshLambertMaterial(),
    lawn: new MeshLambertMaterial(),
    paving: new MeshLambertMaterial({ map: map("paving", 4, 4) }),
    stone: new MeshLambertMaterial({ map: map("stone") }),
    brick: new MeshLambertMaterial({ map: map("brick") }),
    rubble: new MeshLambertMaterial({ map: map("gravel") }),
    glass: new MeshPhongMaterial({
      specular: 10083839,
      shininess: 35,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      side: DoubleSide,
    }),
    light: new MeshBasicMaterial(),
    tower: new MeshLambertMaterial({ map: map("tower", 2, 4) }),
    apt: new MeshLambertMaterial({ map: map("apt", 2, 3) }),
    leaf: new MeshLambertMaterial({ flatShading: true, vertexColors: true, side: DoubleSide }),
    pole: new MeshLambertMaterial(),
    car: new MeshLambertMaterial(),
    ped: new MeshLambertMaterial(),
  };
  for (const n of ["zinc", "clay", "tile", "stucco", "redbrick", "concrete", "membrane"]) {
    mats[n] = new MeshLambertMaterial({ map: map(n) });
  }
  const avenue = map("avenue");
  if (avenue) {
    avenue.colorSpace = NoColorSpace;
    (mats.asphalt as MeshLambertMaterial).map = avenue;
  }
  (mats.pane as MeshLambertMaterial).forceSinglePass = true;
  initInteriorArt({ mats });
  initShopSigns({ mats });
  initShoji({ mats });
  createNeonMaterials(mats, textures);
  createJpMaterials(mats);
  createPropMaterials(mats);
  // Raw `lb` constructor assigns look first (look loop before raw @642002);
  // raw `a && Uy(this)` runs later at raw @644605, so Uy-created jp* materials have no look.
  for (const [n, o] of Object.entries(mats)) o.userData.look = n;
  createJpAtlasMaterials(mats, textures);
  return mats;
}

/** Apply `yn=Ro` to every material table entry (vendor createCity loop). */
export function patchAllMaterials(mats: Record<string, Material>): void {
  for (const material of Object.values(mats)) patchMaterial(material);
}

/**
 * Phase 3b render-instance wiring: build the full material table and apply the `yn` shader
 * patch in one call (what `new DestroyCity(..., { mats })` / BatchRenderer consume).
 */
export function createCityMaterials(textures?: AssetTextures): Record<string, Material> {
  const mats = createMaterials(textures);
  patchAllMaterials(mats);
  return mats;
}
