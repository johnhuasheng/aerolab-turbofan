// ============================================================================
// AEROLAB ULTIMATE · Custom HDR Bloom Post-Processing, Micro-Normal Maps &
// Laser Cross-Section Glow Shader Injection (Zero External Dependencies)
// ============================================================================
window.AeroShaders = (function () {
  'use strict';
  const TAU = Math.PI * 2;

  // 1. Procedural Anisotropic Turned/Brushed Metal Normal Map
  function makeBrushedMetalNormalMap() {
    const W = 256, H = 256;
    const data = new Uint8Array(W * H * 4);
    // Fine circumferential lathe micro-grooves along V/U
    const rowH = new Float32Array(H);
    for (let y = 0; y < H; y++) {
      rowH[y] = Math.sin(y * 0.9) * 0.35 + Math.sin(y * 2.7 + 1.3) * 0.25 + (Math.random() - 0.5) * 0.4;
    }
    for (let y = 0; y < H; y++) {
      const yn = rowH[(y + 1) % H] - rowH[(y + H - 1) % H];
      for (let x = 0; x < W; x++) {
        const micro = (Math.random() - 0.5) * 0.14;
        const nx = micro * 0.35;
        const ny = yn * 0.22 + micro * 0.2;
        const nz = Math.sqrt(Math.max(0.1, 1 - nx * nx - ny * ny));
        const i = (y * W + x) * 4;
        data[i]     = Math.round((nx * 0.5 + 0.5) * 255);
        data[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
        data[i + 2] = Math.round((nz * 0.5 + 0.5) * 255);
        data[i + 3] = 255;
      }
    }
    const tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(4, 4);
    tex.needsUpdate = true;
    return tex;
  }

  // 2. Procedural 3D Woven Carbon-Fiber + Polished Titanium Leading-Edge Sheath Texture for Fan Blades!
  function makeCarbonTitaniumBladeTexture() {
    const W = 512, H = 512;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const ctx = c.getContext('2d');

    // Woven 2x2 twill carbon fiber background
    ctx.fillStyle = '#1e242e';
    ctx.fillRect(0, 0, W, H);
    const tile = 8;
    for (let y = 0; y < H; y += tile) {
      for (let x = 0; x < W; x += tile) {
        const diag = ((x / tile + y / tile) % 4);
        ctx.fillStyle = diag < 2 ? '#2c3543' : '#171c24';
        ctx.fillRect(x, y, tile - 1, tile - 1);
        ctx.fillStyle = diag < 2 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.18)';
        ctx.fillRect(x, y, tile * 0.5, tile - 1);
      }
    }

    // Gleaming Metallic Titanium Leading-Edge & Tip Sheath!
    // In sculptedBlade UV: u = 0 is suction/pressure trailing, u ~ 0.0..0.12 & 0.88..1.0 is trailing, u ~ 0.44..0.56 is leading edge!
    // Wait: in sculptedBlade, i=0 starts at xc=0 (leading edge!), goes to i=N (xc=1 trailing edge), back to i=2N-1 (xc->0 leading edge)!
    // So u near 0.0 (0..0.11) and u near 1.0 (0.89..1.0) is the LEADING EDGE! And v near 1.0 (0.93..1.0) is the BLADE TIP!
    const drawSheathGrad = (x0, x1, fromLeft) => {
      const g = ctx.createLinearGradient(x0, 0, x1, 0);
      if (fromLeft) {
        g.addColorStop(0.0, '#eef4fa');
        g.addColorStop(0.68, '#dce5f0');
        g.addColorStop(0.88, '#9aa8ba');
        g.addColorStop(1.0, 'rgba(30,36,46,0)');
      } else {
        g.addColorStop(0.0, 'rgba(30,36,46,0)');
        g.addColorStop(0.12, '#9aa8ba');
        g.addColorStop(0.32, '#dce5f0');
        g.addColorStop(1.0, '#eef4fa');
      }
      ctx.fillStyle = g;
      ctx.fillRect(Math.min(x0, x1), 0, Math.abs(x1 - x0), H);
    };
    drawSheathGrad(0, W * 0.135, true);
    drawSheathGrad(W * 0.865, W, false);

    // Titanium tip cap band (Canvas top y=0..28 corresponds to UV v=0.945..1.0)
    const tipG = ctx.createLinearGradient(0, 0, 0, 32);
    tipG.addColorStop(0.0, '#e6eef7');
    tipG.addColorStop(0.7, '#cbd6e4');
    tipG.addColorStop(1.0, 'rgba(30,36,46,0)');
    ctx.fillStyle = tipG;
    ctx.fillRect(0, 0, W, 32);

    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  // Roughness map matching Carbon-Titanium Fan Blade (glossy metal sheath = dark low roughness 0.16, satin carbon body = mid roughness 0.42)
  function makeCarbonTitaniumRoughnessMap() {
    const W = 256, H = 256;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#727272'; // ~0.45 roughness for satin epoxy carbon weave
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#282828'; // ~0.15 roughness mirror-brushed titanium sheath
    ctx.fillRect(0, 0, W * 0.12, H);
    ctx.fillRect(W * 0.88, 0, W * 0.12, H);
    ctx.fillRect(0, 0, W, 16);
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  }

  // 3. Shared Laser Section Clipping & Glowing Cut-Edge Shader Hook
  // Injects world-position axial/radial section discard + glowing cyan/amber laser edge highlight!
  const sectionUniforms = {
    uSecActive: { value: 0.0 },     // 0 = off, 1 = axial X scan, 2 = angular sweep
    uSecX:      { value: 9.5 },     // keep fragments with worldX > uSecX (or < depending on dir)
    uSecAngle:  { value: 1.95 },    // angular sweep opening
    uBlueprint: { value: 0.0 }      // 0 = PBR, 1 = CAD Blueprint edge/x-ray shader!
  };

  function injectSectionAndBlueprintShader(mat) {
    mat.onBeforeCompile = function (shader) {
      shader.uniforms.uSecActive = sectionUniforms.uSecActive;
      shader.uniforms.uSecX = sectionUniforms.uSecX;
      shader.uniforms.uSecAngle = sectionUniforms.uSecAngle;
      shader.uniforms.uBlueprint = sectionUniforms.uBlueprint;

      shader.vertexShader = 'varying vec3 vAeroWorldPos;\n' + shader.vertexShader.replace(
        '#include <worldpos_vertex>',
        '#include <worldpos_vertex>\n  vec4 aeroWP = vec4(transformed, 1.0);\n  #ifdef USE_INSTANCING\n    aeroWP = instanceMatrix * aeroWP;\n  #endif\n  aeroWP = modelMatrix * aeroWP;\n  vAeroWorldPos = aeroWP.xyz;'
      );

      shader.fragmentShader =
        'varying vec3 vAeroWorldPos;\n' +
        'uniform float uSecActive;\n' +
        'uniform float uSecX;\n' +
        'uniform float uSecAngle;\n' +
        'uniform float uBlueprint;\n' +
        shader.fragmentShader.replace(
          '#include <dithering_fragment>',
          `
          if (uSecActive > 0.5 && uSecActive < 1.5) {
            float dSec = vAeroWorldPos.x - uSecX;
            if (dSec < 0.0) discard;
            if (dSec < 0.045) {
              float glow = 1.0 - dSec / 0.045;
              gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.05, 0.92, 1.0), glow * 0.92);
            }
          } else if (uSecActive > 1.5) {
            float ang = atan(vAeroWorldPos.z, vAeroWorldPos.y);
            if (ang < 0.0) ang += 6.2831853;
            float rCyl = length(vAeroWorldPos.yz);
            if (rCyl > 0.16 && ang > 0.18 && ang < uSecAngle) {
              discard;
            }
            if (rCyl > 0.16 && ((abs(ang - 0.18) < 0.035 && uSecAngle > 0.22) || abs(ang - uSecAngle) < 0.035)) {
              gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(1.0, 0.52, 0.08), 0.85);
            }
          }
          if (uBlueprint > 0.5) {
            vec3 nrm = normalize(vNormal);
            float rim = 1.0 - abs(dot(nrm, vec3(0.0, 0.0, 1.0)));
            float gridX = abs(fract(vAeroWorldPos.x * 4.0) - 0.5);
            float gridLine = smoothstep(0.47, 0.5, 1.0 - gridX * 2.0) * 0.22;
            vec3 bpBase = vec3(0.04, 0.13, 0.28) + vec3(0.12, 0.58, 0.96) * (pow(rim, 1.8) * 1.15 + gridLine);
            gl_FragColor.rgb = mix(gl_FragColor.rgb, bpBase, 0.88);
          }
          #include <dithering_fragment>
          `
        );
    };
    return mat;
  }

  // 4. Lightweight Dual-Pass HDR Bloom + Tone-Mapped Composite Pipeline
  // Uses WebGLRenderTarget (HalfFloat if supported) for buttery-smooth optical glow on flames, sparks & laser cuts!
  function createPostPipeline(renderer, w, h) {
    const isWebGL2 = renderer.capabilities.isWebGL2;
    const rtType = (isWebGL2 || renderer.extensions.get('OES_texture_half_float'))
      ? THREE.HalfFloatType
      : THREE.UnsignedByteType;

    const sceneRT = new THREE.WebGLRenderTarget(w, h, {
      type: rtType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      stencilBuffer: false
    });
    if (isWebGL2) sceneRT.samples = 4; // Hardware MSAA inside offscreen HDR render target!

    const bw = Math.max(2, Math.floor(w * 0.5)), bh = Math.max(2, Math.floor(h * 0.5));
    const bloomRT1 = new THREE.WebGLRenderTarget(bw, bh, { type: rtType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });
    const bloomRT2 = new THREE.WebGLRenderTarget(bw, bh, { type: rtType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });

    const quadGeo = new THREE.PlaneGeometry(2, 2);
    const orthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    const threshMat = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        uThreshold: { value: 1.18 }
      },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform float uThreshold;
        varying vec2 vUv;
        void main() {
          vec4 c = texture2D(tDiffuse, vUv);
          float lum = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
          float knee = smoothstep(uThreshold - 0.18, uThreshold + 0.35, lum);
          gl_FragColor = vec4(c.rgb * knee, 1.0);
        }
      `,
      depthTest: false, depthWrite: false
    });

    const blurMat = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        uDir: { value: new THREE.Vector2(1 / bw, 0) }
      },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform vec2 uDir;
        varying vec2 vUv;
        void main() {
          vec3 s = texture2D(tDiffuse, vUv).rgb * 0.227027;
          s += texture2D(tDiffuse, vUv + uDir * 1.384615).rgb * 0.316216;
          s += texture2D(tDiffuse, vUv - uDir * 1.384615).rgb * 0.316216;
          s += texture2D(tDiffuse, vUv + uDir * 3.230769).rgb * 0.070270;
          s += texture2D(tDiffuse, vUv - uDir * 3.230769).rgb * 0.070270;
          gl_FragColor = vec4(s, 1.0);
        }
      `,
      depthTest: false, depthWrite: false
    });

    const compMat = new THREE.ShaderMaterial({
      uniforms: {
        tScene: { value: sceneRT.texture },
        tBloom: { value: bloomRT1.texture },
        uBloomStrength: { value: 0.44 },
        uExposure: { value: 1.02 },
        uBgMode: { value: 0.0 } // 0 = Light Studio, 1 = Dark Studio, 2 = CAD Blueprint
      },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `
        uniform sampler2D tScene;
        uniform sampler2D tBloom;
        uniform float uBloomStrength;
        uniform float uExposure;
        uniform float uBgMode;
        varying vec2 vUv;
        vec3 acesFilm(vec3 x) {
          float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14;
          return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
        }
        void main() {
          vec4 sc = texture2D(tScene, vUv);
          vec3 bl = texture2D(tBloom, vUv).rgb;

          // Procedural Dithered Studio Backdrop (zero banding, works in PNG exports!)
          vec2 d = (vUv - vec2(0.5, 0.54)) * vec2(1.35, 1.0);
          float r = clamp(length(d), 0.0, 1.2);
          vec3 bgCenter, bgEdge;
          if (uBgMode < 0.5) {
            bgCenter = vec3(0.935, 0.952, 0.972);
            bgEdge   = vec3(0.745, 0.792, 0.852);
          } else if (uBgMode < 1.5) {
            bgCenter = vec3(0.095, 0.135, 0.195);
            bgEdge   = vec3(0.024, 0.038, 0.062);
          } else {
            bgCenter = vec3(0.045, 0.135, 0.275);
            bgEdge   = vec3(0.018, 0.058, 0.135);
          }
          vec3 bgSrgb = mix(bgCenter, bgEdge, smoothstep(0.0, 1.08, r));
          // Subtle architectural grid in studio center
          vec2 gp = abs(fract(vUv * vec2(32.0, 20.0)) - 0.5);
          float gLine = (1.0 - smoothstep(0.475, 0.5, max(gp.x, gp.y)));
          float gMask = (1.0 - smoothstep(0.15, 0.85, r)) * (uBgMode > 1.5 ? 0.14 : 0.045);
          bgSrgb += (uBgMode < 0.5 ? -vec3(gLine * gMask) : vec3(gLine * gMask * 0.8, gLine * gMask * 1.1, gLine * gMask * 1.5));

          vec3 bgLin = pow(max(bgSrgb, vec3(0.0)), vec3(2.2));
          // Un-premultiply scene RGB safely and blend over studio linear backdrop
          vec3 fgLin = sc.a > 0.0001 ? sc.rgb / sc.a : vec3(0.0);
          vec3 mixedLin = mix(bgLin, fgLin * uExposure, clamp(sc.a, 0.0, 1.0)) + bl * uBloomStrength;

          //Tone-map scene + bloom while keeping light backdrop faithful
          vec3 outSrgb;
          if (uBgMode < 0.5 && sc.a < 0.01 && dot(bl, vec3(1.0)) < 0.02) {
            outSrgb = pow(mixedLin, vec3(1.0 / 2.2));
          } else {
            vec3 tm = acesFilm(mixedLin);
            vec3 rawSrgb = pow(clamp(mixedLin, 0.0, 1.0), vec3(1.0 / 2.2));
            outSrgb = mix(rawSrgb, pow(tm, vec3(1.0 / 2.2)), clamp(sc.a + dot(bl, vec3(0.8)), 0.0, 1.0));
          }
          // Subtle anti-banding hash dither
          float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
          outSrgb += (n - 0.5) / 255.0;
          gl_FragColor = vec4(outSrgb, 1.0);
        }
      `,
      depthTest: false, depthWrite: false
    });

    const quadMesh = new THREE.Mesh(quadGeo, threshMat);
    const postScene = new THREE.Scene();
    postScene.add(quadMesh);

    return {
      compUniforms: compMat.uniforms,
      threshUniforms: threshMat.uniforms,
      setSize(nw, nh, dpr) {
        const pw = Math.max(2, Math.floor(nw * dpr));
        const ph = Math.max(2, Math.floor(nh * dpr));
        sceneRT.setSize(pw, ph);
        const nbw = Math.max(2, Math.floor(pw * 0.45));
        const nbh = Math.max(2, Math.floor(ph * 0.45));
        bloomRT1.setSize(nbw, nbh);
        bloomRT2.setSize(nbw, nbh);
      },
      render(scene, camera) {
        const prevEnc = renderer.outputEncoding;
        const prevTM = renderer.toneMapping;
        // Render linear HDR into sceneRT
        renderer.outputEncoding = THREE.LinearEncoding;
        renderer.toneMapping = THREE.NoToneMapping;
        renderer.setRenderTarget(sceneRT);
        renderer.clear();
        renderer.render(scene, camera);

        // Pass 1: Bright-pass threshold
        quadMesh.material = threshMat;
        threshMat.uniforms.tDiffuse.value = sceneRT.texture;
        renderer.setRenderTarget(bloomRT1);
        renderer.clear();
        renderer.render(postScene, orthoCam);

        // Pass 2 & 3: Two-iteration separable Gaussian HDR blur
        const bwNow = bloomRT1.width, bhNow = bloomRT1.height;
        quadMesh.material = blurMat;
        for (let i = 0; i < 2; i++) {
          const rad = i === 0 ? 1.0 : 2.1;
          blurMat.uniforms.tDiffuse.value = bloomRT1.texture;
          blurMat.uniforms.uDir.value.set(rad / bwNow, 0);
          renderer.setRenderTarget(bloomRT2);
          renderer.render(postScene, orthoCam);

          blurMat.uniforms.tDiffuse.value = bloomRT2.texture;
          blurMat.uniforms.uDir.value.set(0, rad / bhNow);
          renderer.setRenderTarget(bloomRT1);
          renderer.render(postScene, orthoCam);
        }

        // Final Composite + ACES Filmic ToneMapping to screen
        quadMesh.material = compMat;
        compMat.uniforms.tScene.value = sceneRT.texture;
        compMat.uniforms.tBloom.value = bloomRT1.texture;
        renderer.setRenderTarget(null);
        renderer.clear();
        renderer.render(postScene, orthoCam);

        renderer.outputEncoding = prevEnc;
        renderer.toneMapping = prevTM;
      }
    };
  }

  return {
    makeBrushedMetalNormalMap,
    makeCarbonTitaniumBladeTexture,
    makeCarbonTitaniumRoughnessMap,
    sectionUniforms,
    injectSectionAndBlueprintShader,
    createPostPipeline
  };
})();
