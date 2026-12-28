// SPDX-License-Identifier: GPL-3.0-only
import { meshOptions, meshOptionsKey, resolutions } from './character-mesh-options.mjs';
import { normalizeLighting } from './character-mesh-lighting.mjs';
import { prepareCharacterMesh } from './character-mesh-payload.mjs';
import { loadFloorGuitar, loadSeatedPoses, seatedMeshClips } from './character-seated-poses.mjs';
import { alignStandingGuitarNods, loadWideStrum } from './character-wide-strum.mjs';
import {
  floorGuitarClips,
  isFloorGuitar,
  isGuitar,
  johnnyPoses,
  MeshMotionPlayback,
  meshFrameWindow,
  meshGuitarOpacity,
  meshIdleAccent,
  requestedMeshMotion,
} from './character-mesh-motions.mjs';
import { meshSampling } from './character-mesh-sampling.mjs';
import { bindMeshOrbit, orbitMatrix } from './character-mesh-orbit.mjs';
import { JohnnyPoseTeleport, prepareJohnnyTeleport } from './johnny-teleport-motion.mjs';

const seatedOrbit = orbitMatrix({ yaw: 0, pitch: 0 });

const vertex = `#version 300 es
precision highp float;
precision highp int;
layout(location=0) in vec4 uv;
layout(location=1) in vec4 surface;
layout(location=2) in vec3 beforeA;
layout(location=3) in vec3 a;
layout(location=4) in vec3 b;
layout(location=5) in vec3 afterB;
layout(location=6) in vec3 oldBeforeA;
layout(location=7) in vec3 oldA;
layout(location=8) in vec3 oldB;
layout(location=9) in vec3 oldAfterB;
uniform vec3 camera;
uniform mat3 orbitView;
uniform vec3 blend;
uniform vec2 performanceState;
uniform float tapTurn;
uniform vec3 idleAccent;
uniform bool speechMorph;
out vec4 texCoords;
out vec4 material;
out vec3 scenePosition;
out float mouthCavity;
flat out float zone;
uniform bool hasZones;
uniform bool calibratedPlates;
// Equal-interval monotone Hermite tangents. The harmonic mean preserves a
// moving key's velocity. A turning point takes zero velocity without overshoot.
vec3 tangent(vec3 left,vec3 right){
  vec3 same=vec3(greaterThan(left*right,vec3(0.)));
  return 2.*left*right*same/mix(vec3(1.),left+right,same);
}
vec3 samplePose(vec3 before,vec3 left,vec3 right,vec3 after,float t){
  vec3 change=right-left;
  vec3 incoming=tangent(left-before,change);
  vec3 outgoing=tangent(change,after-right);
  return mix(left,right,t)+t*(1.-t)*((1.-t)*(incoming-change)+t*(change-outgoing));
}
void main(){
  vec3 pose=samplePose(beforeA,a,b,afterB,blend.x);
  if(blend.z<1.) pose=mix(samplePose(oldBeforeA,oldA,oldB,oldAfterB,blend.y),pose,blend.z);
  vec3 p=pose*0.0001;
  float mouth=clamp(performanceState.x,0.,1.);
  if(speechMorph){
    // The existing jaw channel holds a 24-bit blend-shape displacement.
    uint morph=uint(surface.y);
    if(morph!=0u){
      vec3 delta=vec3(uvec3(morph&255u,(morph>>8u)&255u,(morph>>16u)&255u))-128.;
      p+=delta*(.0001*mouth);
    }
  } else {
    p.z-=surface.y*mouth*0.012;
  }
  p.z+=smoothstep(0.7,1.5,p.z)*sin(performanceState.y*1.65)*0.002;
  if(any(notEqual(idleAccent,vec3(0.)))){
    // Keep feet planted as the torso shifts above the hips; glances
    // rotate the head and glasses together around the neck.
    float torso=smoothstep(.35,1.32,p.z);
    p.z+=torso*idleAccent.x*(p.x-camera.x)*2.1;
    p.x+=torso*idleAccent.x;
    float neck=smoothstep(1.35,1.48,p.z);
    float yaw=neck*idleAccent.y,pitch=neck*idleAccent.z;
    vec3 pivot=vec3(torso*idleAccent.x,.026,1.427);
    vec3 head=p-pivot;
    head.xy=mat2(cos(yaw),sin(yaw),-sin(yaw),cos(yaw))*head.xy;
    head.yz=mat2(cos(pitch),sin(pitch),-sin(pitch),cos(pitch))*head.yz;
    p=head+pivot;
  }
  if(tapTurn!=0.){
    float torso=smoothstep(.78,1.53,p.z);
    float turn=torso*tapTurn*.44;
    float c=cos(turn),s=sin(turn);
    vec2 center=vec2(camera.x,0.);
    p.xy=center+mat2(c,s,-s,c)*(p.xy-center);
    p.z-=torso*max(tapTurn,0.)*.046;
    p.y-=torso*tapTurn*.055;
  }
  scenePosition=vec3(camera.x-p.x,p.z-camera.y,p.y);
  vec3 view=orbitView*scenePosition;
  gl_Position=vec4(view.xy*2./camera.z,-view.z*.35,1.);
  texCoords=uv; material=surface;
  mouthCavity=calibratedPlates && surface.z<.5 && surface.w>=1. && surface.w<2. ? fract(surface.w)*2. : 0.;
  zone=surface.z>5.5 ? 15. : surface.z>3.5 ? 14. :
    hasZones ? floor(surface.w) : surface.z<.5 ? 1. : surface.z<1.5 ? 5. : 4.;
}`;
const fragment = `#version 300 es
precision highp float;
in vec4 texCoords;
in vec4 material;
in vec3 scenePosition;
in float mouthCavity;
flat in float zone;
uniform bool picking;
uniform bool smoothEdges;
uniform bool calibratedPlates;
uniform sampler2D atlas;
uniform vec3 ambient;
uniform float guitarOpacity;
uniform int lightCount;
uniform vec3 lightPositions[4];
uniform vec3 lightColors[4];
out vec4 color;
void main(){
  vec3 tint;
  float coverage=1.;
  // The secondary arm plate contains an ink/decal shell over the natural arm.
  // Drawing the shell and the skin separately lets the two poses intersect.
  const float organicArmBoundary=(.5*1024.-257.)/2048.;
  if(calibratedPlates && material.z>.5 && material.z<1.5 && texCoords.x<organicArmBoundary) discard;
  if(material.z>3.5 && material.z<5.5){
    tint=material.z<4.5 ? mix(vec3(.11,.08,.07),vec3(.68,.62,.51),pow(material.w,4.)) :
       mix(vec3(.085,.025,.02),vec3(.34,.16,.11),texCoords.x*.65);
  } else {
    vec4 front=texture(atlas,texCoords.xy), back=texture(atlas,texCoords.zw);
    // Both calibrated plates have the same scale. Transfer the ink to the skin
    // using the two tile offsets, retaining the skin's coverage and silhouette.
    if(calibratedPlates && material.z>1.5 && material.z<2.5 && texCoords.x<organicArmBoundary+315./2048.){
      vec4 frontInk=texture(atlas,texCoords.xy-vec2(315./2048.,0.));
      vec4 backInk=texture(atlas,texCoords.zw-vec2(282./2048.,0.));
      front.rgb=mix(front.rgb,front.a*frontInk.rgb/max(frontInk.a,.001),frontInk.a*.8);
      back.rgb=mix(back.rgb,back.a*backInk.rgb/max(backInk.a,.001),backInk.a*.8);
    }
    float side=material.x;
    if(calibratedPlates && material.z>.5 && material.z<3.5){
      // Side faces have no separate portrait. Where the chosen plate ends,
      // use the other camera's visible texel on this same physical surface.
      float fallback=1.-smoothstep(.10,.65,mix(front.a,back.a,side));
      side=mix(side,smoothstep(-.12,.12,back.a-front.a),fallback);
    }
    vec4 c=mix(front,back,side);
    float edge=clamp(fwidth(c.a),.065,.28);
    coverage=smoothstep(.24-edge,.24+edge,c.a);
    if(coverage<.04 || (!smoothEdges && coverage<.5)) discard;
    if(!smoothEdges) coverage=1.;
    // The mip chain was built from premultiplied texels. Invisible atlas RGB
    // must not bleed into hair and metal when the surface moves between texels.
    tint=clamp(c.rgb/max(c.a,.001),0.,1.);
  }
  if(material.z>5.5) coverage*=guitarOpacity;
  if(picking){
    if(coverage<.25) discard;
    color=vec4(zone/255.,0.,0.,1.);
    return;
  }
  vec3 illumination=ambient;
  if(lightCount>0){
    vec3 face=cross(dFdx(scenePosition),dFdy(scenePosition));
    vec3 normal=face/max(length(face),1.e-12);
    for(int i=0;i<lightCount;i++){
      vec3 towardLight=lightPositions[i]-scenePosition;
      float d2=max(dot(towardLight,towardLight),.0001);
      float diffuse=max(0.,(dot(normal,towardLight*inversesqrt(d2))+.25)/1.25);
      illumination+=lightColors[i]*diffuse/(1.+.28*d2);
    }
  }
  vec3 lit=tint*sqrt(illumination);
  // The head atlas was photographed with closed lips. Its colours remain on
  // the rim, but the surfaces behind it need their own dark, recessed material.
  if(mouthCavity>0.){
    vec3 inside=tint*vec3(.23,.12,.135)*sqrt(min(illumination,vec3(1.)));
    lit=mix(lit,inside,mouthCavity);
  }
  color=vec4(lit*coverage,coverage);
}`;

// Body surfaces carry the baked rig label in material.w. Glasses retain their
// specular coefficient and use their own material ID instead.
const hitParts = [
  null,
  'head',
  'hair',
  null,
  'torso',
  'left-arm',
  'right-arm',
  'left-hand',
  'right-hand',
  'left-leg',
  'right-leg',
  'left-foot',
  'right-foot',
  'pelvis',
  'glasses',
  'guitar',
];
async function loadMesh(quality, signal) {
  const response = await fetch(`/model/${quality}/character.meshbin`, { signal });
  if (!response.ok || !response.body) throw Error('3D mesh unavailable');
  signal.throwIfAborted();
  if (typeof Worker !== 'function') return prepareCharacterMesh(response.body);
  const worker = new Worker(new URL('./character-mesh-worker.mjs', import.meta.url), {
    type: 'module',
  });
  const pending = Promise.withResolvers();
  const abort = () => pending.reject(signal.reason);
  signal.addEventListener('abort', abort, { once: true });
  try {
    worker.onmessage = ({ data: { mesh, error } }) => {
      if (mesh) pending.resolve(mesh);
      else pending.reject(Error(error || '3D mesh preparation failed'));
    };
    worker.onerror = (error) => pending.reject(Error(error.message || '3D worker unavailable'));
    worker.onmessageerror = () => pending.reject(Error('3D worker returned invalid data'));
    worker.postMessage(response.body, [response.body]);
    return await pending.promise;
  } finally {
    signal.removeEventListener('abort', abort);
    worker.terminate();
  }
}

function upload(
  gl,
  { data, header: h, geometryOffset, bytesPerFrame, frames, clips, calibratedPlates },
  bitmap,
  seats,
) {
  if (bitmap.width > 2048 || bitmap.height > 2048) throw Error('Invalid 3D materials size');
  let offset = geometryOffset;
  const buffers = [];
  const buffer = (target, bytes) => {
    const id = gl.createBuffer();
    buffers.push(id);
    gl.bindBuffer(target, id);
    gl.bufferData(target, data.subarray(offset, offset + bytes), gl.STATIC_DRAW);
    offset += bytes;
    return id;
  };
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      gl.deleteProgram(program);
      throw Error(log);
    }
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program);
    gl.deleteProgram(program);
    throw Error(log);
  }
  gl.useProgram(program);
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  buffer(gl.ARRAY_BUFFER, h.vertices * 32);
  for (let i = 0; i < 2; i++) {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 32, i * 16);
  }
  buffer(gl.ELEMENT_ARRAY_BUFFER, h.indices * 2);
  const animationBuffer = buffer(gl.ARRAY_BUFFER, bytesPerFrame * frames);
  clips = { ...clips };
  for (const { name, position, ...clip } of seats) {
    const seat = gl.createBuffer();
    buffers.push(seat);
    gl.bindBuffer(gl.ARRAY_BUFFER, seat);
    gl.bufferData(gl.ARRAY_BUFFER, position, gl.STATIC_DRAW);
    clips[name] = { ...clip, offset: 0, seat };
  }
  for (let i = 2; i <= 9; i++) gl.enableVertexAttribArray(i);
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const anisotropy = gl.getExtension('EXT_texture_filter_anisotropic');
  if (anisotropy)
    gl.texParameterf(
      gl.TEXTURE_2D,
      anisotropy.TEXTURE_MAX_ANISOTROPY_EXT,
      Math.min(2, gl.getParameter(anisotropy.MAX_TEXTURE_MAX_ANISOTROPY_EXT)),
    );
  gl.enable(gl.DEPTH_TEST);
  gl.disable(gl.DITHER);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  const sampling = meshSampling(gl);
  const smoothEdges = gl.getUniformLocation(program, 'smoothEdges');
  const guitarOpacity = gl.getUniformLocation(program, 'guitarOpacity');
  gl.uniform1i(gl.getUniformLocation(program, 'speechMorph'), h.speechMorph === 'lips-v1' ? 1 : 0);
  gl.uniform1i(gl.getUniformLocation(program, 'hasZones'), h.hitRegions === 1 ? 1 : 0);
  gl.uniform1i(gl.getUniformLocation(program, 'calibratedPlates'), calibratedPlates ? 1 : 0);
  const picking = gl.getUniformLocation(program, 'picking');
  const pixel = new Uint8Array(4);
  let pickTarget, pickColor, pickDepth;
  gl.uniform3fv(gl.getUniformLocation(program, 'camera'), h.camera);
  const orbitUniform = gl.getUniformLocation(program, 'orbitView');
  let nextOrbit;
  function setOrbit(matrix) {
    nextOrbit = matrix;
  }
  const mix = gl.getUniformLocation(program, 'blend'),
    state = gl.getUniformLocation(program, 'performanceState'),
    tapTurnUniform = gl.getUniformLocation(program, 'tapTurn'),
    idleAccentUniform = gl.getUniformLocation(program, 'idleAccent');
  const lightCount = gl.getUniformLocation(program, 'lightCount');
  const ambient = gl.getUniformLocation(program, 'ambient');
  const positions = gl.getUniformLocation(program, 'lightPositions[0]');
  const colors = gl.getUniformLocation(program, 'lightColors[0]');
  function lightRgb(color, brightness) {
    return [1, 3, 5].map((offset) => {
      const channel = parseInt(color.slice(offset, offset + 2), 16) / 255;
      return channel * channel * brightness;
    });
  }
  function setLighting(options) {
    const lighting = normalizeLighting(options);
    const xyz = new Float32Array(12),
      rgb = new Float32Array(12);
    for (const [i, light] of lighting.lights.entries()) {
      xyz.set([light.x, light.y, light.z], 3 * i);
      rgb.set(lightRgb(light.color, light.brightness), 3 * i);
    }
    gl.useProgram(program);
    gl.uniform3fv(
      ambient,
      lightRgb(lighting.ambientColor, lighting.ambientEnabled ? lighting.ambient : 0),
    );
    gl.uniform1i(lightCount, lighting.lights.length);
    gl.uniform3fv(positions, xyz);
    gl.uniform3fv(colors, rgb);
  }
  function bindPose(sample, clip, attribute) {
    gl.bindBuffer(gl.ARRAY_BUFFER, clip.seat ?? animationBuffer);
    for (const [slot, frame] of [
      sample.before,
      sample.lower,
      sample.upper,
      sample.after,
    ].entries()) {
      const offset = (clip.offset + frame) * bytesPerFrame;
      gl.vertexAttribPointer(attribute + slot, 3, gl.SHORT, false, 0, offset);
    }
  }
  let drawGlasses = false,
    drawGuitar = false;
  function drawSurface(guitarOnly = false) {
    // Keep the hands and body in the depth buffer for the isolated prop capture.
    if (guitarOnly) gl.colorMask(false, false, false, false);
    gl.drawElements(
      gl.TRIANGLES,
      h.groups.body + (drawGlasses ? h.groups.glasses : 0),
      gl.UNSIGNED_SHORT,
      0,
    );
    if (guitarOnly) gl.colorMask(true, true, true, true);
    if (drawGuitar)
      gl.drawElements(
        gl.TRIANGLES,
        h.groups.guitar,
        gl.UNSIGNED_SHORT,
        2 * (h.groups.body + h.groups.glasses),
      );
  }
  function draw(
    current,
    last,
    elapsed,
    oldElapsed,
    transition,
    mouth,
    glasses,
    now,
    smoothing,
    tapTurn,
    idleAccent,
    { hideGuitar = false, guitarOnly = false } = {},
  ) {
    const filtered = sampling.begin(smoothing);
    gl.useProgram(program);
    gl.bindVertexArray(vao);
    if (nextOrbit) {
      gl.uniformMatrix3fv(orbitUniform, false, nextOrbit);
      nextOrbit = null;
    }
    gl.uniform1i(smoothEdges, smoothing ? 1 : 0);
    gl.enable(gl.BLEND);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const active = clips[current];
    const activeSample = meshFrameWindow(active, elapsed);
    const outgoing = transition < 1 ? clips[last] : active;
    const oldSample = transition < 1 ? meshFrameWindow(outgoing, oldElapsed) : activeSample;
    bindPose(activeSample, active, 2);
    bindPose(oldSample, outgoing, 6);
    gl.uniform3f(mix, activeSample.fraction, oldSample.fraction, transition);
    gl.uniform2f(state, mouth, now / 1000);
    gl.uniform1f(tapTurnUniform, tapTurn);
    gl.uniform3f(
      idleAccentUniform,
      idleAccent?.[0] ?? 0,
      idleAccent?.[1] ?? 0,
      idleAccent?.[2] ?? 0,
    );
    drawGlasses = glasses;
    const opacity = guitarOnly ? 1 : hideGuitar ? 0 : meshGuitarOpacity(current, last, transition);
    gl.uniform1f(guitarOpacity, opacity);
    drawGuitar = opacity > 0;
    drawSurface(guitarOnly);
    gl.disable(gl.BLEND);
    if (filtered) {
      sampling.resolve();
      gl.useProgram(program);
      gl.bindVertexArray(vao);
    }
    return filtered;
  }
  function pick(x, y) {
    // Replay the visible surface into one pixel with its current pose, camera,
    // alpha cutouts, and depth ordering. Nothing is read back during animation.
    if (!pickTarget) {
      pickTarget = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, pickTarget);
      const attachment = (format, slot) => {
        const id = gl.createRenderbuffer();
        gl.bindRenderbuffer(gl.RENDERBUFFER, id);
        gl.renderbufferStorage(gl.RENDERBUFFER, format, 1, 1);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, slot, gl.RENDERBUFFER, id);
        return id;
      };
      pickColor = attachment(gl.RGBA8, gl.COLOR_ATTACHMENT0);
      pickDepth = attachment(gl.DEPTH_COMPONENT16, gl.DEPTH_ATTACHMENT);
      gl.bindRenderbuffer(gl.RENDERBUFFER, null);
    } else gl.bindFramebuffer(gl.FRAMEBUFFER, pickTarget);
    const w = gl.drawingBufferWidth,
      h = gl.drawingBufferHeight;
    gl.viewport(-x, -y, w, h);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.DITHER);
    gl.uniform1i(picking, 1);
    drawSurface();
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    gl.uniform1i(picking, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    return pixel[3] ? (hitParts[pixel[0]] ?? null) : null;
  }
  return {
    clips,
    draw,
    pick,
    setLighting,
    setOrbit,
    triangles: h.indices / 3,
    atlasWidth: bitmap.width,
    atlasHeight: bitmap.height,
    dispose() {
      sampling.release();
      gl.deleteFramebuffer(pickTarget ?? null);
      gl.deleteRenderbuffer(pickColor ?? null);
      gl.deleteRenderbuffer(pickDepth ?? null);
      gl.deleteVertexArray(vao);
      for (const id of buffers) gl.deleteBuffer(id);
      gl.deleteTexture(texture);
      gl.deleteProgram(program);
    },
  };
}

export class CharacterMesh {
  constructor(
    host,
    scene,
    onFailure,
    {
      independentOrbit = false,
      suspended = false,
      floorGuitar = false,
      software = false,
      onFirstFrame,
    } = {},
  ) {
    this.host = host;
    this.scene = scene;
    this.onFailure = onFailure;
    this.onFirstFrame = onFirstFrame;
    this.suspended = suspended;
    this.floorGuitar = floorGuitar;
    this.software = software;
    this.options = meshOptions(localStorage, { software });
    this.playback = new MeshMotionPlayback();
    this.motionSerial = 0;
    this.nextIdleGesture = performance.now() + 45000;
    this.reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
    this.cancel = new AbortController();
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'character-mesh';
    this.canvas.hidden = true;
    host.append(this.canvas);
    const { signal } = this.cancel;
    this.resetOrbit = bindMeshOrbit(
      host,
      signal,
      (matrix) => {
        this.orbitMatrix = matrix;
        if (!this.seatedOrbit) this.model?.setOrbit(matrix);
        if (independentOrbit) this.drawNow();
      },
      { persistent: !independentOrbit, canOrbit: () => !this.seatedOrbit },
    );
    const refresh = () => {
      const oldQuality = this.options.quality;
      this.options = meshOptions(localStorage, { software });
      this.model?.setLighting(this.options.lighting);
      if (this.options.quality !== oldQuality) this.startRendering();
    };
    window.addEventListener(
      'storage',
      (event) => {
        if (event.key === meshOptionsKey || event.key === null) refresh();
      },
      { signal },
    );
    window.addEventListener('character-mesh-options-changed', refresh, { signal });
    window.addEventListener('pagehide', () => this.dispose(), { signal, once: true });
    this.canvas.addEventListener(
      'webglcontextlost',
      (event) => {
        event.preventDefault();
        clearTimeout(this.timer);
        this.loading?.abort();
        this.poseTeleport?.stop();
        this.guitarArrival?.stop();
        this.lastPoseFrame = null;
        this.model = null;
        this.gesture = null;
        this.host.dispatchEvent(new Event('character-mesh-clips'));
        this.query = null;
        this.host.classList.remove('mesh-ready');
        this.canvas.hidden = true;
      },
      { signal },
    );
    this.canvas.addEventListener('webglcontextrestored', () => this.startRendering(), { signal });
    this.initialized = this.startRendering();
  }
  async startRendering() {
    if (this.suspended || this.cancel.signal.aborted) return;
    this.loading?.abort();
    this.loading = new AbortController();
    const { signal } = this.loading;
    const quality = this.options.quality;
    if (this.model && this.loadedQuality === quality) return;
    try {
      this.gl = this.canvas.getContext('webgl2', {
        alpha: true,
        antialias: false,
        powerPreference: 'low-power',
        failIfMajorPerformanceCaveat: !this.software,
      });
      const gl = this.gl;
      if (!gl) throw Error('Hardware WebGL 2 unavailable');
      const [data, image, seating, wideStrum, floorStrum] = await Promise.all([
        loadMesh(quality, signal),
        fetch(`/model/${quality}/materials.webp`, { signal }).then((r) => {
          if (!r.ok) throw Error('Missing materials');
          return r.blob();
        }),
        fetch(`/model/${quality}/seated.meshbin`, { signal }).catch(() => null),
        fetch(`/model/${quality}/wide-strum.meshbin`, { signal }).catch(() => null),
        this.floorGuitar
          ? fetch(`/model/${quality}/floor-guitar.meshbin`, { signal }).catch(() => null)
          : null,
      ]);
      if (signal.aborted) return;
      const bitmap = await createImageBitmap(image, { premultiplyAlpha: 'premultiply' });
      try {
        if (signal.aborted || gl.isContextLost()) return;
        const [seats, floorClips, wideClip] = await Promise.all([
          loadSeatedPoses(seating, data).catch(() => []),
          loadFloorGuitar(floorStrum, data).catch(() => []),
          loadWideStrum(wideStrum, data).catch(() => null),
        ]);
        if (signal.aborted || gl.isContextLost()) return;
        alignStandingGuitarNods(data, wideClip);
        const model = upload(gl, data, bitmap, [
          ...seats,
          ...floorClips,
          ...(wideClip ? [wideClip] : []),
        ]);
        model.setLighting(this.options.lighting);
        model.setOrbit(this.seatedOrbit ? seatedOrbit : this.orbitMatrix);
        this.poseTeleport?.stop();
        this.lastPoseFrame = null;
        this.model?.dispose();
        this.model = model;
        const { current, from } = this.playback;
        if ((current && !model.clips[current.name]) || (from && !model.clips[from.name]))
          this.playback.reset();
        if (this.gesture && !model.clips[this.gesture.name]) this.gesture = null;
        this.loadedQuality = quality;
        this.canvas.dataset.quality = quality;
        this.canvas.dataset.triangles = String(model.triangles);
        this.canvas.dataset.atlas = `${model.atlasWidth}x${model.atlasHeight}`;
        delete this.canvas.dataset.error;
      } finally {
        bitmap.close();
      }
      this.gpuTimer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
      if (this.query) gl.deleteQuery(this.query);
      this.query = null;
      this.nextProbe = 0;
      this.duty = 0;
      clearTimeout(this.timer);
      this.tick();
      this.host.dispatchEvent(new Event('character-mesh-clips'));
    } catch (error) {
      if (signal.aborted) return;
      this.loading.abort();
      this.canvas.dataset.error = error.message;
      console.warn('Character 3D:', error.message);
      if (!this.model) this.onFailure?.();
    }
  }
  pick(point) {
    if (!this.model || this.canvas.hidden || this.gl.isContextLost()) return undefined;
    if (this.poseTeleport?.run) return null;
    const rect = this.canvas.getBoundingClientRect();
    const u = (point.x - rect.left) / rect.width,
      v = (point.y - rect.top) / rect.height;
    if (!(u >= 0 && u < 1 && v >= 0 && v < 1)) return null;
    return this.model.pick(
      Math.floor(u * this.canvas.width),
      this.canvas.height - 1 - Math.floor(v * this.canvas.height),
    );
  }
  cameraImage() {
    // Camera timers run independently of the compositor, which can clear the
    // WebGL drawing buffer as soon as it presents. Copy the next drawn frame.
    this.cameraFrameRequested = true;
    return this.cameraFrame?.canvas;
  }
  captureTeleportFrame() {
    if (!this.model || this.canvas.hidden || this.reduceMotion.matches) return null;
    if (this.teleportFrame) return this.teleportFrame.promise;
    this.poseTeleport?.stop();
    this.guitarArrival?.stop();
    const request = Promise.withResolvers();
    this.teleportFrame = request;
    request.timer = setTimeout(() => this.finishTeleportFrame(null), 150);
    this.drawNow();
    return request.promise;
  }
  drawNow() {
    if (!this.model) return;
    clearTimeout(this.timer);
    this.tick();
  }
  finishTeleportFrame(value) {
    const request = this.teleportFrame;
    if (!request) return;
    this.teleportFrame = null;
    clearTimeout(request.timer);
    request.resolve(value);
  }
  playGesture(name) {
    const scene = this.scene();
    if (scene.seated) {
      if (scene.seated !== 'sit-floor' || !isGuitar(name)) return false;
      name = floorGuitarClips[name] ?? name;
    }
    const clip = this.model?.clips[name];
    const timedGuitar = name === 'guitarWide' || isFloorGuitar(name);
    if (
      (!clip?.oneShot && !(timedGuitar && clip?.repeat)) ||
      this.cancel.signal.aborted ||
      this.gl.isContextLost() ||
      document.hidden ||
      !scene.visible
    )
      return false;
    this.gesture = {
      name,
      started: null,
      manual: true,
      duration: clip.duration * (clip.repeat ? 3 : 1),
    };
    this.drawNow();
    return true;
  }
  capturePose(effects) {
    try {
      return prepareJohnnyTeleport({ seed: this.frames, effects }, this.canvas);
    } catch {
      return null;
    }
  }
  startGuitarArrival(drawArgs, effects, holdPose) {
    try {
      const captureTime = performance.now();
      this.model.draw(...drawArgs, { guitarOnly: true });
      const guitar = this.capturePose(effects);
      if (!guitar?.bands.length) return;
      this.guitarArrival ??= new JohnnyPoseTeleport(this.canvas, 'character-guitar-arrival');
      const heldPose = holdPose ? drawArgs.slice(0, 5) : null;
      this.guitarArrivalPose = heldPose;
      this.guitarArrival.startArrival(
        guitar,
        () => !document.hidden && this.scene().visible && !this.reduceMotion.matches,
        () => {
          if (
            heldPose &&
            this.guitarArrivalPose === heldPose &&
            !this.scene().preview &&
            this.playback.current?.name === drawArgs[0]
          ) {
            const delay = performance.now() - captureTime;
            this.playback.shift(delay);
            if (this.gesture?.name === drawArgs[0] && this.gesture.started !== null)
              this.gesture.started += delay;
          }
          queueMicrotask(() => this.drawNow());
        },
      );
    } catch {
      // The live model is the fallback if a prop snapshot cannot be captured.
      this.guitarArrival?.stop();
    }
  }
  hideGuitarWhileAssembling(motion, drawArgs, effects, skip) {
    const opacity = meshGuitarOpacity(motion.current, motion.previous, motion.blend);
    if (!isGuitar(motion.current)) {
      // An interrupted assembly never exposed the live prop.
      if (this.guitarArrival?.run || opacity === 0) this.guitarEquipped = false;
      this.guitarArrival?.stop();
      return !this.guitarEquipped;
    }
    if (skip) {
      this.guitarArrival?.stop();
      this.guitarEquipped = true;
      return false;
    }
    if (!this.guitarEquipped && opacity === 1) {
      this.guitarEquipped = true;
      this.startGuitarArrival(drawArgs, effects, !motion.beatSynced);
    }
    return !this.guitarEquipped || Boolean(this.guitarArrival?.run);
  }
  tick = () => {
    if (this.cancel.signal.aborted || !this.model || this.gl.isContextLost()) return;
    const scene = this.scene(),
      now = performance.now();
    if (this.cameraFrame && now - this.cameraFrameAt > 1000) this.cameraFrame = null;
    if ((document.hidden || !scene.visible) && !this.teleportFrame) {
      this.poseTeleport?.stop();
      this.guitarArrival?.stop();
      this.lastPoseFrame = null;
      this.hiddenAt ??= now;
      this.gesture = null;
      this.nextIdleGesture = now + 45000;
      this.timer = setTimeout(this.tick, 250);
      return;
    }
    if (this.hiddenAt !== undefined) {
      this.playback.shift(now - this.hiddenAt);
      this.hiddenAt = undefined;
    }
    // Keep the prop synced with the 3D surface when Chromium slows animation callbacks.
    this.guitarArrival?.paint(now);
    const gl = this.gl,
      ext = this.gpuTimer;
    if (this.query && gl.getQueryParameter(this.query, gl.QUERY_RESULT_AVAILABLE)) {
      if (!gl.getParameter(ext.GPU_DISJOINT_EXT))
        this.duty = Math.max(
          this.duty * 0.8,
          gl.getQueryParameter(this.query, gl.QUERY_RESULT) / 1e6,
        );
      gl.deleteQuery(this.query);
      this.query = null;
    }
    const frameMs = 1000 / this.options.fps;
    // Keep one stable sample grid as the character moves. GPU duty is still
    // bounded by frame pacing, without repeatedly resampling the portrait.
    const density = { low: 1, medium: 1.15, high: 1.5 }[this.loadedQuality];
    const size = Math.min(
      resolutions[this.loadedQuality],
      Math.max(
        96,
        Math.ceil(
          Math.max(this.host.clientWidth, this.host.clientHeight) *
            (devicePixelRatio || 1) *
            density,
        ),
      ),
    );
    if (this.canvas.width !== size || this.canvas.height !== size) {
      this.canvas.width = this.canvas.height = size;
      gl.viewport(0, 0, size, size);
    }
    const preview = scene.preview;
    const reduced = this.reduceMotion.matches;
    const seat = preview?.mode ?? scene.seated;
    const seated = seatedMeshClips.includes(seat) || isFloorGuitar(seat);
    if (seated && !this.model.clips[seat]) {
      this.canvas.hidden = true;
      this.host.classList.remove('mesh-ready');
      this.poseTeleport?.stop();
      this.guitarArrival?.stop();
      this.lastPoseFrame = null;
      this.finishTeleportFrame(null);
      this.timer = setTimeout(this.tick, 200);
      return;
    }
    const lockedSeat = seated && Boolean(scene.seated);
    if (lockedSeat !== this.seatedOrbit) {
      this.seatedOrbit = lockedSeat;
      this.model.setOrbit(lockedSeat ? seatedOrbit : this.orbitMatrix);
    }
    if (
      this.gesture &&
      (isFloorGuitar(this.gesture.name) ? scene.seated !== 'sit-floor' : Boolean(scene.seated))
    )
      this.gesture = null;
    const base = requestedMeshMotion(scene, this.options, this.model.clips, reduced);
    if (base !== 'idle') this.nextIdleGesture = now + 45000;
    if (
      this.gesture &&
      ((this.gesture.started !== null && now - this.gesture.started >= this.gesture.duration) ||
        (!this.gesture.manual && (base !== 'idle' || reduced)))
    )
      this.gesture = null;
    if (
      scene.ambient &&
      !preview &&
      !reduced &&
      base === 'idle' &&
      !this.gesture &&
      this.model.clips.fingerSnap &&
      now >= this.nextIdleGesture
    ) {
      this.gesture = {
        name: 'fingerSnap',
        started: null,
        manual: false,
        duration: this.model.clips.fingerSnap.duration,
      };
    }
    if (this.gesture) this.nextIdleGesture = now + 45000;
    const restart = this.gesture?.started === null;
    const holdPose = reduced && !this.gesture && (seated || !this.options.guitar);
    const clip = this.gesture?.name ?? base;
    const poseEffect =
      !reduced && !this.teleportFrame && Object.hasOwn(johnnyPoses, clip)
        ? scene.poseEffects
        : null;
    if (!poseEffect) this.poseTeleport?.stop();
    const pendingPose = poseEffect && this.lastPoseFrame && this.lastPoseFrame.name !== clip;
    const activePose = pendingPose && this.poseTeleport?.run;
    let departure;
    if (pendingPose && !activePose) {
      // The WebGL drawing buffer does not survive compositing. Repaint the
      // last displayed posture only when we need a departure snapshot.
      this.model.draw(...this.lastPoseFrame.args);
      departure = this.capturePose(poseEffect);
    }
    const previousClip = this.playback.current?.name;
    // The crossed legs share the same keys, so only the arms blend while
    // Johnny reaches for the instrument or returns it.
    const staysOnFloor =
      scene.seated === 'sit-floor' && (previousClip === 'sit-floor' || isFloorGuitar(previousClip));
    const motion = this.playback.sample(clip, now, {
      restart,
      snap:
        Boolean(preview || (scene.seated && !staysOnFloor) || departure || activePose) || reduced,
      sampleAt: preview?.elapsed ?? (holdPose ? 0 : undefined),
      music: !preview && !reduced ? scene.music : null,
      clips: this.model.clips,
    });
    if (restart && motion.entered) {
      this.gesture.started = now;
      this.canvas.dataset.motionSerial = String(++this.motionSerial);
    }
    const probing = now >= this.nextProbe && !this.query;
    if (probing && ext) {
      this.query = gl.createQuery();
      gl.beginQuery(ext.TIME_ELAPSED_EXT, this.query);
    }
    const started = performance.now();
    const idleAccent =
      !preview &&
      !reduced &&
      scene.ambient &&
      (motion.current === 'idle'
        ? meshIdleAccent(motion.elapsed, motion.blend)
        : motion.previous === 'idle' && meshIdleAccent(motion.oldElapsed, 1 - motion.blend));
    const activePoseSample = [
      motion.current,
      motion.previous,
      motion.elapsed,
      motion.oldElapsed,
      motion.blend,
    ];
    // Keep beat-driven strokes moving while the captured prop assembles.
    // A manually started pose can wait for the prop before playing.
    if (motion.beatSynced) this.guitarArrivalPose = null;
    const poseSample =
      this.guitarArrival?.run && this.guitarArrivalPose && isGuitar(motion.current)
        ? this.guitarArrivalPose
        : activePoseSample;
    const drawArgs = [
      ...poseSample,
      scene.mouth || 0,
      this.options.glasses,
      reduced ? 0 : now,
      this.options.edgeSmoothing,
      seated ? 0 : (scene.tapReaction?.turn(now, reduced) ?? 0),
      idleAccent,
    ];
    const hideGuitar = this.hideGuitarWhileAssembling(
      motion,
      drawArgs,
      scene.guitarEffects ?? scene.poseEffects,
      reduced || Boolean(this.teleportFrame),
    );
    const filtered = this.model.draw(...drawArgs, { hideGuitar });
    this.lastPoseFrame =
      poseEffect && Object.hasOwn(johnnyPoses, motion.current)
        ? { name: motion.current, args: drawArgs }
        : null;
    if (departure || activePose) {
      const arrival = this.capturePose(poseEffect);
      if (arrival?.bands.length) {
        if (activePose) {
          // A rapid second change uses the same timeline and latest destination.
          activePose.arrival = arrival;
        } else {
          this.poseTeleport ??= new JohnnyPoseTeleport(this.canvas);
          this.poseTeleport.start(
            departure,
            arrival,
            () =>
              !document.hidden && !this.reduceMotion.matches && Boolean(this.scene().poseEffects),
          );
        }
      }
    }
    if (this.filtered !== filtered) {
      this.filtered = filtered;
      this.canvas.dataset.edgeSmoothing = String(filtered);
    }
    if (probing) {
      if (ext) gl.endQuery(ext.TIME_ELAPSED_EXT);
      else gl.finish();
      this.nextProbe = now + 900;
      this.duty = Math.max(this.duty * 0.8, performance.now() - started);
    }
    const firstFrame = this.canvas.hidden;
    this.canvas.hidden = false;
    this.canvas.dataset.motion = motion.current;
    this.host.classList.add('mesh-ready');
    this.frames = (this.frames || 0) + 1;
    this.canvas.dataset.frames = String(this.frames);
    if (firstFrame) this.onFirstFrame?.();
    if (this.teleportFrame) {
      try {
        const image = document.createElement('canvas');
        image.width = image.height = Math.min(size, 384);
        const ink = image.getContext('2d');
        ink.drawImage(this.canvas, 0, 0, image.width, image.height);
        this.finishTeleportFrame(image.toDataURL('image/png').split(',')[1]);
      } catch {
        this.finishTeleportFrame(null);
      }
    }
    if (this.cameraFrameRequested) {
      this.cameraFrameRequested = false;
      this.cameraFrame ??= document.createElement('canvas').getContext('2d');
      if (this.cameraFrame) {
        const { canvas } = this.cameraFrame;
        if (canvas.width !== size || canvas.height !== size) canvas.width = canvas.height = size;
        this.cameraFrame.globalCompositeOperation = 'copy';
        this.cameraFrame.drawImage(this.canvas, 0, 0);
        canvas.avatarTextureRevision = this.frames;
        this.cameraFrameAt = now;
      }
    }
    // Budget about 6% of wall time per draw, reserving headroom for window composition.
    const delay = Math.max(preview && !preview.playing ? 160 : frameMs, this.duty / 0.06);
    this.timer = setTimeout(this.tick, Math.max(1, delay - (performance.now() - now)));
  };
  releaseRendering() {
    this.finishTeleportFrame(null);
    this.poseTeleport?.stop();
    this.guitarArrival?.stop();
    this.loading?.abort();
    clearTimeout(this.timer);
    if (this.query) this.gl?.deleteQuery(this.query);
    this.query = null;
    this.model?.dispose();
    this.host.classList.remove('mesh-ready');
    this.canvas.hidden = true;
    this.cameraFrame = null;
    this.model = null;
    this.lastPoseFrame = null;
  }
  setSuspended(value) {
    if (this.cancel.signal.aborted || value === this.suspended) return;
    this.suspended = value;
    if (value) {
      this.hiddenAt ??= performance.now();
      this.gesture = null;
      this.nextIdleGesture = this.hiddenAt + 45000;
      this.releaseRendering();
    } else {
      this.initialized = this.startRendering();
    }
  }
  dispose() {
    if (this.cancel.signal.aborted) return;
    this.cancel.abort();
    this.releaseRendering();
    this.poseTeleport?.dispose();
    this.guitarArrival?.dispose();
    this.gl?.getExtension('WEBGL_lose_context')?.loseContext();
    this.canvas.remove();
    this.gl = null;
  }
}
