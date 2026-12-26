// SPDX-License-Identifier: GPL-3.0-only
const vertex = `#version 300 es
const vec2 vertices[3]=vec2[3](vec2(-1.,-1.),vec2(3.,-1.),vec2(-1.,3.));
void main(){gl_Position=vec4(vertices[gl_VertexID],0.,1.);}`;
const fragment = `#version 300 es
precision highp float;
uniform sampler2D frame;
out vec4 color;
float luma(vec3 rgb){return dot(rgb,vec3(.2126,.7152,.0722));}
void main(){
  ivec2 p=ivec2(gl_FragCoord.xy), last=textureSize(frame,0)-1;
  vec4 c=texelFetch(frame,p,0);
  vec4 l=texelFetch(frame,max(p-ivec2(1,0),ivec2(0)),0);
  vec4 r=texelFetch(frame,min(p+ivec2(1,0),last),0);
  vec4 t=texelFetch(frame,min(p+ivec2(0,1),last),0);
  vec4 b=texelFetch(frame,max(p-ivec2(0,1),ivec2(0)),0);
  vec4 average=.25*(l+r+t+b);
  // Soften corners and subpixel openings without washing out straight silhouettes.
  float corner=min(abs(l.a-r.a),abs(t.a-b.a));
  float hole=abs(c.a-average.a);
  float shape=max(.45*corner, smoothstep(.48,.84,hole));
  // A single inconsistent texel between similar opaque neighbours is unstable
  // in motion. Never filter a coherent line, a texture boundary or the whole face.
  float low=min(min(luma(l.rgb),luma(r.rgb)),min(luma(t.rgb),luma(b.rgb)));
  float high=max(max(luma(l.rgb),luma(r.rgb)),max(luma(t.rgb),luma(b.rgb)));
  float y=luma(c.rgb), isolated=max(low-y,y-high);
  float spike=.65*smoothstep(.10,.32,isolated)*(1.-smoothstep(.10,.25,high-low))*
              min(c.a,min(min(l.a,r.a),min(t.a,b.a)));
  color=mix(c,average,max(shape,spike));
}`;

// Coverage sampling smooths subpixel geometry such as strings, hair and fingers.
// Five same-size taps then resolve isolated texture highlights in premultiplied RGBA.
export function meshSampling(gl) {
  let target,
    texture,
    depth,
    geometryTarget,
    geometryColor,
    supportsTwoSamples,
    program,
    vao,
    width,
    height,
    unavailable = false;
  function releaseGeometry() {
    gl.deleteFramebuffer(geometryTarget ?? null);
    gl.deleteRenderbuffer(geometryColor ?? null);
    gl.deleteRenderbuffer(depth ?? null);
    geometryTarget = geometryColor = depth = null;
  }
  function releaseTarget() {
    releaseGeometry();
    gl.deleteFramebuffer(target ?? null);
    gl.deleteTexture(texture ?? null);
    target = texture = null;
  }
  function attachBuffer(format, attachment, samples) {
    const buffer = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, buffer);
    if (samples === 2) gl.renderbufferStorageMultisample(gl.RENDERBUFFER, 2, format, width, height);
    else gl.renderbufferStorage(gl.RENDERBUFFER, format, width, height);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, attachment, gl.RENDERBUFFER, buffer);
    return buffer;
  }
  function begin(enabled) {
    if (!enabled || unavailable) {
      if (target) releaseTarget();
      return false;
    }
    if (!program) {
      program = gl.createProgram();
      for (const [type, source] of [
        [gl.VERTEX_SHADER, vertex],
        [gl.FRAGMENT_SHADER, fragment],
      ]) {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        gl.attachShader(program, shader);
        gl.deleteShader(shader);
      }
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        unavailable = true;
        return false;
      }
      vao = gl.createVertexArray();
      gl.useProgram(program);
      gl.uniform1i(gl.getUniformLocation(program, 'frame'), 1);
    }
    if (!target || width !== gl.drawingBufferWidth || height !== gl.drawingBufferHeight) {
      releaseTarget();
      width = gl.drawingBufferWidth;
      height = gl.drawingBufferHeight;
      target = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, target);
      texture = gl.createTexture();
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, width, height);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.activeTexture(gl.TEXTURE0);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      // Require exactly two samples in both formats so drivers cannot silently
      // promote the attachments to four or eight samples on constrained GPUs.
      supportsTwoSamples ??= [gl.RGBA8, gl.DEPTH_COMPONENT24].every((format) =>
        gl.getInternalformatParameter(gl.RENDERBUFFER, format, gl.SAMPLES)?.includes(2),
      );
      if (
        supportsTwoSamples &&
        gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE
      ) {
        geometryTarget = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, geometryTarget);
        geometryColor = attachBuffer(gl.RGBA8, gl.COLOR_ATTACHMENT0, 2);
        depth = attachBuffer(gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT, 2);
        if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
          releaseGeometry();
          gl.bindFramebuffer(gl.FRAMEBUFFER, target);
          supportsTwoSamples = false;
        }
      }
      if (!geometryTarget) depth = attachBuffer(gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT, 1);
      gl.bindRenderbuffer(gl.RENDERBUFFER, null);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        releaseTarget();
        unavailable = true;
        return false;
      }
    } else gl.bindFramebuffer(gl.FRAMEBUFFER, geometryTarget ?? target);
    return true;
  }
  function resolve() {
    if (geometryTarget) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, geometryTarget);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, target);
      gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(program);
    gl.bindVertexArray(vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.DEPTH_TEST);
  }
  function release() {
    releaseTarget();
    gl.deleteVertexArray(vao ?? null);
    gl.deleteProgram(program ?? null);
  }
  return { begin, resolve, release };
}
