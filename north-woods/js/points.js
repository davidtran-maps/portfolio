/* Draws the laser points on the map with the graphics card (a MapLibre "custom layer").
   Files come from scripts/18_prepare_web.py: 8 bytes per point. */
class PointCloud {
  constructor() {
    this.id = "points"; this.type = "custom"; this.renderingMode = "3d";
    this.show = { 2016: 0, 2024: 0 };          // how visible each year is, 0 to 1
    this.clouds = {}; this.waiting = {};
  }

  onAdd(map, gl) {
    this.map = map; this.gl = gl;
    const vertex = `#version 300 es
      precision highp float;
      layout(location=0) in vec2 place; layout(location=1) in float up; layout(location=2) in vec2 info;
      uniform mat4 view; uniform vec3 fx, fy; uniform vec3 fx2, fy2; uniform float metre, dot_m, pixels, biggest;
      out vec3 color;
      vec3 ramp(float h) {                       // same greens as the strips, one hue from dark to light
        vec3 a = vec3(.13,.21,.22), b = vec3(.18,.42,.36), c = vec3(.40,.70,.52), d = vec3(.87,.97,.83);
        return h < 6. ? mix(a, b, h / 6.) : h < 12. ? mix(b, c, (h - 6.) / 6.) : mix(c, d, min((h - 12.) / 7., 1.));
      }
      void main() {
        vec2 p = place / 7.;                     // metres from the middle of the area
        vec3 q = vec3(p.x * p.x, p.x * p.y, p.y * p.y);
        vec3 at = vec3(fx.y * p.x + fx.z * p.y + dot(fx2, q), fy.y * p.x + fy.z * p.y + dot(fy2, q), up / 50. * metre);
        gl_Position = view * vec4(at, 1.);
        color = info.y > .5 ? vec3(.98, .58, .27) : ramp(info.x / 8.);
        float size = dot_m * (info.y > .5 ? 1.5 : 1.) * pixels / gl_Position.w;
        gl_PointSize = clamp(size, 1.3, biggest);
      }`;
    const fragment = `#version 300 es
      precision mediump float; in vec3 color; uniform float alpha; out vec4 ink;
      void main() {
        if (length(gl_PointCoord - .5) > .5) discard;
        ink = vec4(color * alpha, alpha);
      }`;
    const make = (kind, code) => {
      const s = gl.createShader(kind); gl.shaderSource(s, code); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    this.program = gl.createProgram();
    gl.attachShader(this.program, make(gl.VERTEX_SHADER, vertex));
    gl.attachShader(this.program, make(gl.FRAGMENT_SHADER, fragment));
    gl.linkProgram(this.program);
    this.at = (name) => gl.getUniformLocation(this.program, name);
  }

  /* Download one year's points, once. Small screens use the first part only: the file is shuffled. */
  load(year) {
    if (!this.waiting[year]) {
      this.waiting[year] = (async () => {
        this.fit ??= await (await fetch("data/points.json")).json();
        const answer = await fetch(`data/points_${year}.bin`);
        if (!answer.ok) throw new Error(`points ${year}: ${answer.status}`);
        const data = await answer.arrayBuffer(), gl = this.gl;
        const cloud = { count: data.byteLength / 8, shape: gl.createVertexArray() };
        gl.bindVertexArray(cloud.shape);
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.SHORT, false, 8, 0);
        gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 1, gl.UNSIGNED_SHORT, false, 8, 4);
        gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.UNSIGNED_BYTE, false, 8, 6);
        gl.bindVertexArray(null);
        this.clouds[year] = cloud;
        this.map.triggerRepaint();
      })();
      this.waiting[year].catch(() => { delete this.waiting[year]; });   // lets a later scroll try again
    }
    return this.waiting[year];
  }

  render(gl, args) {
    const years = Object.keys(this.clouds).filter((y) => this.show[y] > .01);
    if (!years.length) return;
    const { fx, fy, metre } = this.fit, m = args.defaultProjectionData.mainMatrix;
    // Move the middle of the area into the matrix using full-precision numbers, or the dots would shake
    const view = new Float32Array(m);
    for (let r = 0; r < 4; r++) view[12 + r] = m[r] * fx[0] + m[4 + r] * fy[0] + m[12 + r];
    gl.useProgram(this.program);
    gl.uniformMatrix4fv(this.at("view"), false, view);
    gl.uniform3f(this.at("fx"), 0, fx[1], fx[2]); gl.uniform3f(this.at("fy"), 0, fy[1], fy[2]);
    gl.uniform3f(this.at("fx2"), fx[3], fx[4], fx[5]); gl.uniform3f(this.at("fy2"), fy[3], fy[4], fy[5]);
    gl.uniform1f(this.at("metre"), metre);
    // Dot size follows distance: pixels covered by one metre, one unit away
    const tall = gl.drawingBufferHeight, fov = this.map.getVerticalFieldOfView() * Math.PI / 180;
    const metrePixels = tall / (2 * Math.tan(fov / 2)) / this.metresPerPixel();
    gl.uniform1f(this.at("pixels"), metrePixels); gl.uniform1f(this.at("biggest"), 9 * devicePixelRatio);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true);
    gl.clear(gl.DEPTH_BUFFER_BIT);             // dots hide each other, but the smoother map terrain never hides them
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const part = innerWidth < 700 ? .5 : 1;
    for (const y of years) {
      gl.uniform1f(this.at("alpha"), this.show[y]);
      gl.uniform1f(this.at("dot_m"), part < 1 ? 1.1 : .85);
      gl.bindVertexArray(this.clouds[y].shape);
      gl.drawArrays(gl.POINTS, 0, Math.floor(this.clouds[y].count * part));
    }
    gl.bindVertexArray(null);
  }

  /* MapLibre's depth value is in screen pixels, so convert it to metres at the current zoom */
  metresPerPixel() {
    const lat = this.map.getCenter().lat * Math.PI / 180;
    return 40075016.686 * Math.cos(lat) / (512 * 2 ** this.map.getZoom());
  }
}
