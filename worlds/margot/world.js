    // Scene and Renderer
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x9ad8ff);
    scene.fog = new THREE.Fog(0x9ad8ff, 75, 210);

    const camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.1, 350);
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    document.body.appendChild(renderer.domElement);

    // Lighting
    const hemiLight = new THREE.HemisphereLight(0xffffff, 0x6ea858, 0.75);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xfff6e5, 0.95);
    sunLight.position.set(35, 55, 30);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    sunLight.shadow.camera.near = 5;
    sunLight.shadow.camera.far = 160;
    const d = 45;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    sunLight.shadow.bias = -0.0005;
    scene.add(sunLight);
    scene.add(sunLight.target);

    // Gradient sky dome - a big inward-facing sphere with a cheap vertical
    // gradient shader (no canvas redraw cost, just two colour uniforms), so
    // the sky has some depth instead of being one flat background colour.
    // It re-centres on the player every frame so it's never left behind as
    // you roam the map; applyTime() keeps its colours in step with day/night.
    const skyUniforms = {
      topColor: { value: new THREE.Color(0x4a90d9) },
      bottomColor: { value: new THREE.Color(0x9ad8ff) },
      offset: { value: 20 },
      exponent: { value: 0.7 }
    };
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(300, 20, 14),
      new THREE.ShaderMaterial({
        uniforms: skyUniforms,
        vertexShader:
          "varying vec3 vWorldPosition;" +
          "void main() {" +
          "  vec4 wp = modelMatrix * vec4(position, 1.0);" +
          "  vWorldPosition = wp.xyz;" +
          "  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);" +
          "}",
        fragmentShader:
          "uniform vec3 topColor;" +
          "uniform vec3 bottomColor;" +
          "uniform float offset;" +
          "uniform float exponent;" +
          "varying vec3 vWorldPosition;" +
          "void main() {" +
          "  float h = normalize(vWorldPosition + vec3(0.0, offset, 0.0)).y;" +
          "  gl_FragColor = vec4(mix(bottomColor, topColor, max(pow(max(h, 0.0), exponent), 0.0)), 1.0);" +
          "}",
        side: THREE.BackSide,
        fog: false,
        depthWrite: false
      })
    );
    sky.renderOrder = -1;
    scene.add(sky);

    // Slow drifting clouds - a handful of simple puffy clusters (a few
    // flattened spheres each), cheap enough to not need their own shadows.
    const clouds = [];
    const cloudMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, fog: true });
    function makeCloud(x, y, z) {
      const g = new THREE.Group();
      const puffs = 3 + Math.floor(Math.random() * 3);
      for (let i = 0; i < puffs; i++) {
        const r = 3 + Math.random() * 2.4;
        const puff = new THREE.Mesh(new THREE.SphereGeometry(r, 8, 6), cloudMat);
        puff.position.set((Math.random() - 0.5) * 9, (Math.random() - 0.5) * 1.6, (Math.random() - 0.5) * 5);
        puff.scale.y = 0.55;
        puff.castShadow = false;
        puff.receiveShadow = false;
        g.add(puff);
      }
      g.position.set(x, y, z);
      g.userData.speed = 0.35 + Math.random() * 0.5;
      scene.add(g);
      clouds.push(g);
      return g;
    }
    for (let i = 0; i < 12; i++) {
      makeCloud(-100 + Math.random() * 580, 55 + Math.random() * 20, -50 + Math.random() * 160);
    }
    const CLOUD_FIELD = { minX: -140, maxX: 520 };
    function updateClouds(dt) {
      clouds.forEach((cl) => {
        cl.position.x += cl.userData.speed * dt;
        if (cl.position.x > CLOUD_FIELD.maxX) cl.position.x = CLOUD_FIELD.minX;
      });
    }

    // Procedural Textures
    function makeStudTexture(baseColour, studColour) {
      const c = document.createElement("canvas");
      c.width = 128;
      c.height = 128;
      const ctx = c.getContext("2d");
      ctx.fillStyle = baseColour;
      ctx.fillRect(0, 0, 128, 128);
      ctx.strokeStyle = "rgba(0,0,0,0.06)";
      ctx.lineWidth = 2;
      ctx.strokeRect(1, 1, 126, 126);

      for (let x = 32; x <= 96; x += 64) {
        for (let y = 32; y <= 96; y += 64) {
          ctx.beginPath();
          ctx.arc(x, y, 16, 0, Math.PI * 2);
          ctx.fillStyle = studColour;
          ctx.fill();
          ctx.strokeStyle = "rgba(0,0,0,0.12)";
          ctx.lineWidth = 2;
          ctx.stroke();
        }
      }
      const tex = new THREE.CanvasTexture(c);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      return tex;
    }

    function makeTileTexture(colA, colB) {
      const c = document.createElement("canvas");
      c.width = 128;
      c.height = 128;
      const ctx = c.getContext("2d");
      ctx.fillStyle = colA;
      ctx.fillRect(0, 0, 128, 128);
      ctx.fillStyle = colB;
      ctx.fillRect(0, 0, 64, 64);
      ctx.fillRect(64, 64, 64, 64);
      const tex = new THREE.CanvasTexture(c);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      return tex;
    }

    // ---- A small library of neutral, tileable canvas textures for surface
    // detail (grass, paving, asphalt, brick, wood plank, roof tile). Each one
    // is drawn in light/neutral greys so a material's own .color still tints
    // it - the same texture works under any house's colour, keeping this
    // reusable for the per-house variety work that comes in a later pass.
    function makeGrassTexture() {
      const size = 128;
      const c = document.createElement("canvas");
      c.width = c.height = size;
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#67b659";
      ctx.fillRect(0, 0, size, size);
      for (let i = 0; i < 220; i++) {
        const x = Math.random() * size, y = Math.random() * size;
        ctx.fillStyle = Math.random() < 0.5 ? "rgba(255,255,255,0.05)" : "rgba(10,60,10,0.07)";
        ctx.beginPath();
        ctx.ellipse(x, y, 2.5 + Math.random() * 2, 1.1 + Math.random(), Math.random() * Math.PI, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.strokeStyle = "rgba(25,80,25,0.2)";
      ctx.lineWidth = 1;
      for (let i = 0; i < 70; i++) {
        const x = Math.random() * size, y = Math.random() * size;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + (Math.random() - 0.5) * 3, y - 4 - Math.random() * 3);
        ctx.stroke();
      }
      const tex = new THREE.CanvasTexture(c);
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      return tex;
    }

    function makePavingTexture() {
      const size = 128;
      const c = document.createElement("canvas");
      c.width = c.height = size;
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#cacaca";
      ctx.fillRect(0, 0, size, size);
      ctx.strokeStyle = "rgba(0,0,0,0.12)";
      ctx.lineWidth = 2;
      const slab = size / 3;
      for (let x = 0; x <= size; x += slab) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, size);
        ctx.stroke();
      }
      for (let y = 0; y <= size; y += slab) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(size, y);
        ctx.stroke();
      }
      for (let i = 0; i < 40; i++) {
        ctx.fillStyle = "rgba(0,0,0,0.045)";
        ctx.beginPath();
        ctx.arc(Math.random() * size, Math.random() * size, 1 + Math.random() * 2, 0, Math.PI * 2);
        ctx.fill();
      }
      const tex = new THREE.CanvasTexture(c);
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      return tex;
    }

    function makeAsphaltTexture() {
      const size = 128;
      const c = document.createElement("canvas");
      c.width = c.height = size;
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#3a3d42";
      ctx.fillRect(0, 0, size, size);
      for (let i = 0; i < 480; i++) {
        const v = 18 + Math.random() * 28;
        ctx.fillStyle = "rgba(" + v + "," + v + "," + (v + 4) + ",0.5)";
        ctx.fillRect(Math.random() * size, Math.random() * size, 1, 1);
      }
      const tex = new THREE.CanvasTexture(c);
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      return tex;
    }

    function makeBrickTexture() {
      const size = 128;
      const c = document.createElement("canvas");
      c.width = c.height = size;
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#b3b3b3"; // mortar - the building's own colour tints all of this
      ctx.fillRect(0, 0, size, size);
      const rows = 8, bw = size / 4, bh = size / rows;
      ctx.fillStyle = "#e2e2e2";
      for (let r = 0; r < rows; r++) {
        const offset = (r % 2) * (bw / 2);
        for (let x = -bw; x < size + bw; x += bw) {
          ctx.fillRect(x + offset + 1, r * bh + 1, bw - 2, bh - 2);
        }
      }
      const tex = new THREE.CanvasTexture(c);
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      return tex;
    }

    function makePlankTexture() {
      const size = 128;
      const c = document.createElement("canvas");
      c.width = c.height = size;
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#d6d6d6";
      ctx.fillRect(0, 0, size, size);
      const planks = 6, ph = size / planks;
      for (let i = 0; i < planks; i++) {
        ctx.fillStyle = i % 2 ? "#cccccc" : "#dadada";
        ctx.fillRect(0, i * ph, size, ph - 2);
        ctx.strokeStyle = "rgba(0,0,0,0.05)";
        for (let g = 0; g < 3; g++) {
          const gy = i * ph + 3 + g * (ph / 4);
          ctx.beginPath();
          ctx.moveTo(0, gy);
          ctx.lineTo(size, gy + (Math.random() - 0.5) * 4);
          ctx.stroke();
        }
      }
      const tex = new THREE.CanvasTexture(c);
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      return tex;
    }

    function makeRoofTileTexture() {
      const size = 128;
      const c = document.createElement("canvas");
      c.width = c.height = size;
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#cfcfcf";
      ctx.fillRect(0, 0, size, size);
      const rows = 8, rh = size / rows, scallop = size / 10;
      for (let r = 0; r < rows; r++) {
        const offset = (r % 2) * scallop;
        ctx.fillStyle = r % 2 ? "#c2c2c2" : "#d8d8d8";
        for (let x = -scallop * 2; x < size + scallop * 2; x += scallop * 2) {
          ctx.beginPath();
          ctx.arc(x + offset, r * rh, scallop, 0, Math.PI, false);
          ctx.fill();
        }
      }
      const tex = new THREE.CanvasTexture(c);
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      return tex;
    }

    function makeFaceTexture() {
      const c = document.createElement("canvas");
      c.width = 128;
      c.height = 128;
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#f5cd30";
      ctx.fillRect(0, 0, 128, 128);
      ctx.fillStyle = "#1b1b1b";
      ctx.beginPath();
      ctx.arc(44, 48, 7, 0, Math.PI * 2);
      ctx.arc(84, 48, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#1b1b1b";
      ctx.lineWidth = 6;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.arc(64, 64, 22, 0.2 * Math.PI, 0.8 * Math.PI);
      ctx.stroke();
      return new THREE.CanvasTexture(c);
    }

    // World Collision Registry
    const colliders = [];
    const cameraBlockers = [];

    function addBox(w, h, d, x, y, z, material, opts = {}) {
      const geo = new THREE.BoxGeometry(w, h, d);
      const mesh = new THREE.Mesh(geo, material);
      mesh.position.set(x, y, z);
      mesh.castShadow = opts.castShadow !== false;
      mesh.receiveShadow = opts.receiveShadow !== false;
      scene.add(mesh);

      if (opts.solid) {
        colliders.push({
          minX: x - w / 2,
          maxX: x + w / 2,
          minY: y - h / 2,
          maxY: y + h / 2,
          minZ: z - d / 2,
          maxZ: z + d / 2,
          active: true
        });
      }
      if (opts.camBlock) {
        cameraBlockers.push(mesh);
      }
      return mesh;
    }

    // Blank Starter Baseplate
    const grassTex = makeGrassTexture();
    grassTex.repeat.set(200, 90);
    const groundMat = new THREE.MeshStandardMaterial({ map: grassTex, roughness: 0.9 });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(900, 320), groundMat);
    ground.position.x = 200;
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);

    // Neighbourhood Road, Kerbs, Pavement and Walkway
    const asphaltTex = makeAsphaltTexture();
    asphaltTex.repeat.set(140, 2);
    const asphaltMat = new THREE.MeshStandardMaterial({ color: 0x35383d, roughness: 0.92, map: asphaltTex });
    const pavementTex = makePavingTexture();
    pavementTex.repeat.set(90, 1.2);
    const pavementMat = new THREE.MeshStandardMaterial({ color: 0xc9ccd1, roughness: 0.85, map: pavementTex });
    const kerbMat = new THREE.MeshStandardMaterial({ color: 0xb3b7be, roughness: 0.8 });
    const dashMat = new THREE.MeshStandardMaterial({ color: 0xf4f4f4, roughness: 0.6 });

    // Road runs east to west at z = 19
    addBox(900, 0.08, 10, 200, 0.04, 19, asphaltMat, { castShadow: false });
    // Centre dashed lines
    for (let x = -244; x <= 656; x += 8) {
      addBox(4, 0.09, 0.25, x, 0.045, 19, dashMat, { castShadow: false });
    }
    // Pavement on house side (z = 12.5) and opposite side (z = 25.5)
    addBox(900, 0.16, 3, 200, 0.08, 12.5, pavementMat, { castShadow: false });
    addBox(900, 0.16, 3, 200, 0.08, 25.5, pavementMat, { castShadow: false });
    addBox(900, 0.2, 0.25, 200, 0.1, 14.0, kerbMat, { castShadow: false });
    addBox(900, 0.2, 0.25, 200, 0.1, 24.0, kerbMat, { castShadow: false });

    // Front walkway from pavement to house porch
    addBox(3.2, 0.12, 5.2, 0, 0.06, 8.6, pavementMat, { castShadow: false });

    // ---- Bramble Row: a second street, running parallel to the main road ----
    // Mirrors the main road's cross-section exactly, just shifted +63 in z.
    const LANE2_N = 73.9;
    const LANE2_S = 89.5;
    const ROAD2_Z = [69, 95]; // [south-row z, north-row z] for buildings on this street
    addBox(260, 0.08, 10, 30, 0.04, 82, asphaltMat, { castShadow: false });
    for (let x = -100; x <= 160; x += 8) {
      addBox(4, 0.09, 0.25, x, 0.045, 82, dashMat, { castShadow: false });
    }
    addBox(260, 0.16, 3, 30, 0.08, LANE2_N + 1.6, pavementMat, { castShadow: false });
    addBox(260, 0.16, 3, 30, 0.08, LANE2_S - 1.6, pavementMat, { castShadow: false });
    addBox(260, 0.2, 0.25, 30, 0.1, 77.0, kerbMat, { castShadow: false });
    addBox(260, 0.2, 0.25, 30, 0.1, 87.0, kerbMat, { castShadow: false });

    // A short connector street joining the main road to Bramble Row, so you
    // can actually drive or walk between the two - Acorn Walk.
    addBox(8, 0.08, 53, 85, 0.04, 50.5, asphaltMat, { castShadow: false });
    addBox(2.6, 0.16, 53, 85 - 5.3, 0.08, 50.5, pavementMat, { castShadow: false });
    addBox(2.6, 0.16, 53, 85 + 5.3, 0.08, 50.5, pavementMat, { castShadow: false });
    addBox(0.25, 0.2, 53, 85 - 4.0, 0.1, 50.5, kerbMat, { castShadow: false });
    addBox(0.25, 0.2, 53, 85 + 4.0, 0.1, 50.5, kerbMat, { castShadow: false });

    // Streetlamp
    const lampMetalMat = new THREE.MeshStandardMaterial({ color: 0x2f343a, metalness: 0.5, roughness: 0.4 });
    const lampBulbMat = new THREE.MeshStandardMaterial({
      color: 0xfff5cc,
      emissive: 0xffd27d,
      emissiveIntensity: 0.4
    });
    const lampX = 7.5;
    const lampZ = 12.9;
    addBox(0.55, 0.35, 0.55, lampX, 0.3, lampZ, lampMetalMat, { solid: true });
    addBox(0.24, 7.2, 0.24, lampX, 3.8, lampZ, lampMetalMat, { solid: true });
    addBox(0.2, 0.2, 2.2, lampX, 7.3, lampZ + 1.0, lampMetalMat);
    const lampBulb = addBox(0.55, 0.22, 0.9, lampX, 7.12, lampZ + 1.85, lampBulbMat, { castShadow: false });

    // Pink ribbon and bows tied round the lamp post
    const ribbonPink = new THREE.MeshStandardMaterial({ color: 0xff6fae, roughness: 0.55 });
    const ribbonBand = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.26, 16), ribbonPink);
    ribbonBand.position.set(lampX, 3.6, lampZ);
    scene.add(ribbonBand);
    [-1, 1].forEach((s) => {
      const lampBow = makeBow(ribbonPink);
      lampBow.scale.setScalar(0.95);
      lampBow.position.set(lampX, 3.6, lampZ + s * 0.26);
      scene.add(lampBow);
    });

    const streetLight = new THREE.PointLight(0xffdd99, 0.6, 32, 1.5);
    streetLight.position.set(lampX, 6.8, lampZ + 1.85);
    scene.add(streetLight);

    // Materials for the Pink 2-Bedroom House
    const pinkWallExt = new THREE.MeshStandardMaterial({ color: 0xf4a8c4, roughness: 0.7 });
    const pinkWallInt = new THREE.MeshStandardMaterial({ color: 0xfce0ec, roughness: 0.75 });
    const trimWhite = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 });
    const roofPink = new THREE.MeshStandardMaterial({ color: 0xd96b94, roughness: 0.65 });
    const woodFloorMat = new THREE.MeshStandardMaterial({ color: 0xead2c3, roughness: 0.7 });
    const bathTileTex = makeTileTexture("#f9d6e5", "#ffffff");
    bathTileTex.repeat.set(6, 9);
    const bathFloorMat = new THREE.MeshStandardMaterial({ map: bathTileTex, roughness: 0.5 });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0xd9f2ff,
      transparent: true,
      opacity: 0.35,
      roughness: 0.1
    });

    // House Footprint: x from -10 to +10, z from -10 to +6, floor top at y = 0.2
    const wallH = 5.4;
    const wallY = 0.2 + wallH / 2;
    const t = 0.4;

    // Floor Slab & Front Porch
    addBox(20.4, 0.2, 16.4, 0, 0.1, -2, woodFloorMat, { castShadow: false });
    addBox(4.8, 0.2, 2.2, 0, 0.1, 7.1, trimWhite, { castShadow: false });
    // Bathroom tiled floor overlay
    addBox(4.8, 0.03, 8.8, 0.5, 0.215, -5.5, bathFloorMat, { castShadow: false });

    // Exterior Walls
    // Back wall (z = -10)
    addBox(15.2, wallH, t, -2.6, wallY, -10, pinkWallExt, { solid: true, camBlock: true });
    addBox(2.2, 1.4, t, 6.1, 4.9, -10, pinkWallExt, { solid: true, camBlock: true });
    addBox(3.0, wallH, t, 8.7, wallY, -10, pinkWallExt, { solid: true, camBlock: true });
    // Left wall (x = -10)
    // (now an inside wall with a doorway from the master bedroom into the music room)
    addBox(t, wallH, 2.2, -10, wallY, -8.9, pinkWallExt, { solid: true, camBlock: true });
    addBox(t, 1.4, 2.2, -10, 4.9, -6.7, pinkWallExt, { solid: true, camBlock: true });
    addBox(t, wallH, 11.6, -10, wallY, 0.2, pinkWallExt, { solid: true, camBlock: true });
    // Right wall (x = 10)
    addBox(t, wallH, 16, 10, wallY, -2, pinkWallExt, { solid: true, camBlock: true });

    // Front wall (z = 6) with front door opening (x = -1.5 to 1.5) and windows
    // Left section of front wall (-10 to -1.5)
    addBox(2.2, wallH, t, -8.9, wallY, 6, pinkWallExt, { solid: true, camBlock: true });
    addBox(3.6, 1.5, t, -6.0, 0.95, 6, pinkWallExt, { solid: true, camBlock: true });
    addBox(3.6, 1.5, t, -6.0, 4.85, 6, pinkWallExt, { solid: true, camBlock: true });
    addBox(3.6, 2.4, 0.08, -6.0, 2.9, 6, glassMat, { castShadow: false });
    addBox(2.7, wallH, t, -2.85, wallY, 6, pinkWallExt, { solid: true, camBlock: true });

    // Right section of front wall (1.5 to 10)
    addBox(2.7, wallH, t, 2.85, wallY, 6, pinkWallExt, { solid: true, camBlock: true });
    addBox(3.6, 1.5, t, 6.0, 0.95, 6, pinkWallExt, { solid: true, camBlock: true });
    addBox(3.6, 1.5, t, 6.0, 4.85, 6, pinkWallExt, { solid: true, camBlock: true });
    addBox(3.6, 2.4, 0.08, 6.0, 2.9, 6, glassMat, { castShadow: false });
    addBox(2.2, wallH, t, 8.9, wallY, 6, pinkWallExt, { solid: true, camBlock: true });

    // Header above front door
    addBox(3.2, 1.4, t, 0, 4.9, 6, pinkWallExt, { solid: true, camBlock: true });

    // White corner trims
    addBox(0.5, wallH, 0.5, -10.05, wallY, 6.05, trimWhite);
    addBox(0.5, wallH, 0.5, 10.05, wallY, 6.05, trimWhite);
    addBox(0.5, wallH, 0.5, -10.05, wallY, -10.05, trimWhite);
    addBox(0.5, wallH, 0.5, 10.05, wallY, -10.05, trimWhite);

    // Interactive Front Door
    const doorPivot = new THREE.Group();
    doorPivot.position.set(-1.45, 0.2, 6);
    scene.add(doorPivot);

    const doorMat = new THREE.MeshStandardMaterial({ color: 0xe65c90, roughness: 0.45 });
    const handleMat = new THREE.MeshStandardMaterial({ color: 0xf7d060, metalness: 0.7, roughness: 0.25 });

    const doorMesh = new THREE.Mesh(new THREE.BoxGeometry(2.9, 4.0, 0.2), doorMat);
    doorMesh.position.set(1.45, 2.0, 0);
    doorMesh.castShadow = true;
    doorMesh.receiveShadow = true;
    doorMesh.name = "frontDoor";
    doorPivot.add(doorMesh);

    const knobOut = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 12), handleMat);
    knobOut.position.set(2.55, 1.9, 0.16);
    doorPivot.add(knobOut);
    const knobIn = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 12), handleMat);
    knobIn.position.set(2.55, 1.9, -0.16);
    doorPivot.add(knobIn);

    const doorCollider = {
      minX: -1.5,
      maxX: 1.5,
      minY: 0.2,
      maxY: 4.2,
      minZ: 5.75,
      maxZ: 6.25,
      active: true
    };
    colliders.push(doorCollider);

    let doorOpen = false;
    let doorAngle = 0;

    function toggleDoor() {
      doorOpen = !doorOpen;
      doorCollider.active = !doorOpen;
    }

    // Interior Divider Walls
    // Back rooms split at z = -1:
    // Master Bedroom: x = -10 to -2, z = -10 to -1 (doorway at x = -6.5 to -4.0)
    // Bathroom: x = -2 to 3, z = -10 to -1 (doorway at x = -0.6 to 1.6)
    // Second Bedroom: x = 3 to 10, z = -10 to -1 (doorway at x = 5.2 to 7.7)
    const wallT = 0.3;

    // Divider along z = -1
    addBox(3.5, wallH, wallT, -8.25, wallY, -1, pinkWallInt, { solid: true, camBlock: true });
    addBox(2.5, 1.4, wallT, -5.25, 4.9, -1, pinkWallInt, { solid: true, camBlock: true });
    addBox(3.4, wallH, wallT, -2.3, wallY, -1, pinkWallInt, { solid: true, camBlock: true });
    addBox(2.2, 1.4, wallT, 0.5, 4.9, -1, pinkWallInt, { solid: true, camBlock: true });
    addBox(3.6, wallH, wallT, 3.4, wallY, -1, pinkWallInt, { solid: true, camBlock: true });
    addBox(2.5, 1.4, wallT, 6.45, 4.9, -1, pinkWallInt, { solid: true, camBlock: true });
    addBox(2.3, wallH, wallT, 8.85, wallY, -1, pinkWallInt, { solid: true, camBlock: true });

    // Wall between Master Bedroom and Bathroom (x = -2, z = -10 to -1)
    addBox(wallT, wallH, 9, -2, wallY, -5.5, pinkWallInt, { solid: true, camBlock: true });
    // Wall between Bathroom and Second Bedroom (x = 3, z = -10 to -1)
    addBox(wallT, wallH, 9, 3, wallY, -5.5, pinkWallInt, { solid: true, camBlock: true });

    // Ceiling & Pitched Roof
    addBox(21.2, 0.3, 17.2, 0, 5.75, -2, trimWhite, { camBlock: true });
    const roofGeo = new THREE.ConeGeometry(15.2, 4.2, 4);
    const roof = new THREE.Mesh(roofGeo, roofPink);
    roof.position.set(0, 7.95, -2);
    roof.rotation.y = Math.PI / 4;
    roof.scale.set(1.05, 1, 0.85);
    roof.castShadow = true;
    scene.add(roof);

    // Interior Lights
    const interiorLights = [];
    function addRoomLight(x, z) {
      const fixture = addBox(1.2, 0.14, 1.2, x, 5.55, z, lampBulbMat, { castShadow: false });
      const light = new THREE.PointLight(0xfff0f5, 0.75, 18, 1.4);
      light.position.set(x, 5.1, z);
      scene.add(light);
      interiorLights.push(light);
      return fixture;
    }
    addRoomLight(-5.5, 2.5);
    addRoomLight(5.5, 2.5);
    addRoomLight(-6, -5.5);
    addRoomLight(0.5, -5.5);
    addRoomLight(6.5, -5.5);

    // Furniture Materials
    const cabinetPink = new THREE.MeshStandardMaterial({ color: 0xf7b2cc, roughness: 0.45 });
    const deepPink = new THREE.MeshStandardMaterial({ color: 0xd65a8a, roughness: 0.55 });
    const blushPink = new THREE.MeshStandardMaterial({ color: 0xffd1e3, roughness: 0.8 });
    const counterMat = new THREE.MeshStandardMaterial({ color: 0xfaf7f9, roughness: 0.3 });
    const metalMat = new THREE.MeshStandardMaterial({ color: 0xd0d5dc, metalness: 0.6, roughness: 0.3 });
    const darkScreen = new THREE.MeshStandardMaterial({ color: 0x1b1d24, roughness: 0.25 });

    // 1. Open-Plan Kitchen (Front Left: x = -9.5 to -2.5, z = -0.5 to 5.5)
    // Back counter against left wall
    addBox(1.3, 1.35, 5.6, -9.1, 0.88, 2.2, cabinetPink, { solid: true });
    addBox(1.4, 0.12, 5.7, -9.1, 1.6, 2.2, counterMat);
    // Sink basin and tap
    addBox(0.8, 0.08, 1.1, -9.05, 1.65, 2.2, metalMat);
    addBox(0.15, 0.5, 0.15, -9.45, 1.9, 2.2, metalMat);
    // Pink fridge
    addBox(1.4, 3.1, 1.4, -9.05, 1.75, -0.05, blushPink, { solid: true });
    addBox(0.08, 0.9, 0.08, -8.32, 2.2, 0.45, metalMat);
    // Kitchen island
    addBox(1.4, 1.35, 3.4, -5.6, 0.88, 2.4, cabinetPink, { solid: true });
    addBox(1.6, 0.12, 3.6, -5.6, 1.6, 2.4, counterMat);
    // Stools
    for (let sz = 1.3; sz <= 3.5; sz += 1.1) {
      addBox(0.55, 0.9, 0.55, -4.3, 0.65, sz, trimWhite, { solid: true });
      addBox(0.6, 0.15, 0.6, -4.3, 1.15, sz, deepPink);
    }

    // 2. Open-Plan Living Area (Front Right: x = 2 to 9.5, z = -0.5 to 5.5)
    // Rug
    addBox(5.2, 0.05, 4.2, 5.8, 0.225, 2.5, blushPink, { castShadow: false });
    // Pink sofa facing right wall TV
    addBox(1.5, 0.75, 3.8, 4.0, 0.58, 2.5, deepPink, { solid: true });
    addBox(0.35, 1.3, 3.8, 3.4, 0.95, 2.5, deepPink, { solid: true });
    addBox(1.5, 1.0, 0.35, 4.0, 0.75, 0.75, deepPink, { solid: true });
    addBox(1.5, 1.0, 0.35, 4.0, 0.75, 4.25, deepPink, { solid: true });
    // Coffee table
    addBox(1.2, 0.65, 2.2, 6.2, 0.53, 2.5, trimWhite, { solid: true });
    // TV Unit against right wall
    addBox(0.9, 0.9, 3.2, 9.2, 0.65, 2.5, cabinetPink, { solid: true });
    addBox(0.14, 1.6, 2.8, 9.3, 2.1, 2.5, darkScreen);

    // 3. Master Bedroom (Back Left: x = -10 to -2, z = -10 to -1)
    addBox(4.8, 0.05, 5.2, -6.0, 0.225, -6.2, blushPink, { castShadow: false });
    // Double bed against back wall
    addBox(3.4, 0.75, 3.8, -6.2, 0.58, -7.8, trimWhite, { solid: true });
    addBox(3.2, 0.3, 2.9, -6.2, 1.02, -7.35, deepPink);
    addBox(3.4, 1.8, 0.25, -6.2, 1.15, -9.6, cabinetPink, { solid: true });
    addBox(1.1, 0.25, 0.6, -7.0, 1.05, -9.05, trimWhite);
    addBox(1.1, 0.25, 0.6, -5.4, 1.05, -9.05, trimWhite);
    // Bedside tables
    addBox(0.9, 0.9, 0.9, -8.5, 0.65, -9.1, cabinetPink, { solid: true });
    addBox(0.9, 0.9, 0.9, -3.9, 0.65, -9.1, cabinetPink, { solid: true });
    // Wardrobe
    addBox(1.1, 3.3, 2.6, -9.2, 1.85, -3.6, trimWhite, { solid: true });

    // 4. Bathroom (Back Middle: x = -2 to 3, z = -10 to -1)
    // Bathtub along back wall
    addBox(3.6, 0.9, 1.7, 0.5, 0.65, -8.8, trimWhite, { solid: true });
    addBox(3.1, 0.12, 1.2, 0.5, 1.06, -8.8, glassMat, { castShadow: false });
    // Vanity and mirror on left bathroom wall
    addBox(1.1, 1.3, 2.2, -1.2, 0.85, -5.2, cabinetPink, { solid: true });
    addBox(1.15, 0.12, 2.25, -1.2, 1.54, -5.2, counterMat);
    addBox(0.1, 1.6, 1.8, -1.78, 2.8, -5.2, metalMat);
    // Toilet on right bathroom wall
    addBox(0.9, 0.75, 0.8, 2.2, 0.58, -5.0, trimWhite, { solid: true });
    addBox(0.4, 1.2, 0.8, 2.55, 1.0, -5.0, trimWhite, { solid: true });

    // 5. Second Bedroom (Back Right: x = 3 to 10, z = -10 to -1)
    addBox(3.8, 0.05, 4.4, 6.5, 0.225, -5.8, blushPink, { castShadow: false });
    // Single bed
    addBox(2.2, 0.75, 3.6, 8.4, 0.58, -7.8, trimWhite, { solid: true });
    addBox(2.0, 0.28, 2.7, 8.4, 1.0, -7.35, cabinetPink);
    addBox(2.2, 1.5, 0.25, 8.4, 1.0, -9.55, deepPink, { solid: true });
    addBox(1.3, 0.24, 0.6, 8.4, 1.02, -9.0, trimWhite);
    // Desk and chair
    addBox(1.2, 1.3, 2.6, 4.0, 0.85, -7.4, trimWhite, { solid: true });
    addBox(0.8, 0.8, 0.8, 5.1, 0.6, -7.4, deepPink, { solid: true });

    // 6. Music Room extension (x = -18 to -10, z = -10 to 6)
    addBox(8.2, 0.2, 16.4, -14.1, 0.1, -2, woodFloorMat, { castShadow: false });
    addBox(8.2, wallH, t, -14.1, wallY, -10, pinkWallExt, { solid: true, camBlock: true });
    addBox(t, wallH, 16, -18, wallY, -2, pinkWallExt, { solid: true, camBlock: true });
    addBox(2.0, wallH, t, -17, wallY, 6, pinkWallExt, { solid: true, camBlock: true });
    addBox(4.0, 1.5, t, -14, 0.95, 6, pinkWallExt, { solid: true, camBlock: true });
    addBox(4.0, 1.5, t, -14, 4.85, 6, pinkWallExt, { solid: true, camBlock: true });
    addBox(4.0, 2.4, 0.08, -14, 2.9, 6, glassMat, { castShadow: false });
    addBox(2.0, wallH, t, -11, wallY, 6, pinkWallExt, { solid: true, camBlock: true });
    addBox(0.5, wallH, 0.5, -18.05, wallY, 6.05, trimWhite);
    addBox(0.5, wallH, 0.5, -18.05, wallY, -10.05, trimWhite);
    addBox(8.2, 0.3, 17.2, -14.7, 5.75, -2, trimWhite, { camBlock: true });
    (function () {
      const r2 = new THREE.Mesh(new THREE.ConeGeometry(6.4, 2.8, 4), roofPink);
      r2.position.set(-14.4, 7.3, -2);
      r2.rotation.y = Math.PI / 4;
      r2.scale.set(1, 1, 1.95);
      r2.castShadow = true;
      scene.add(r2);
    })();
    addRoomLight(-14, -2);
    // Dance floor
    const danceTex = makeTileTexture("#ff8fc0", "#ffffff");
    danceTex.repeat.set(3, 3);
    addBox(5.6, 0.04, 5.6, -14, 0.22, 0.6, new THREE.MeshStandardMaterial({ map: danceTex, roughness: 0.35 }), { castShadow: false });
    // DJ desk with turntables, and two big speakers
    addBox(3.4, 1.3, 1.1, -14, 0.85, -9.0, trimWhite, { solid: true });
    [-0.9, 0.9].forEach((ox) => {
      const deck = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.06, 24), darkScreen);
      deck.position.set(-14 + ox, 1.54, -9.0);
      scene.add(deck);
      const lab = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.07, 16), deepPink);
      lab.position.set(-14 + ox, 1.545, -9.0);
      scene.add(lab);
    });
    [-16.9, -11.1].forEach((sx) => {
      addBox(1.3, 3.2, 1.2, sx, 1.8, -9.0, darkScreen, { solid: true });
      [[2.6, 0.42], [1.4, 0.5]].forEach(([sy, sr]) => {
        const cone = new THREE.Mesh(new THREE.CylinderGeometry(sr, sr, 0.06, 24), deepPink);
        cone.rotation.x = Math.PI / 2;
        cone.position.set(sx, sy, -8.38);
        scene.add(cone);
      });
    });
    // Microphone on a stand
    addBox(0.08, 2.5, 0.08, -14, 1.45, -6.4, metalMat, { solid: true });
    (function () {
      const mic = new THREE.Mesh(new THREE.SphereGeometry(0.16, 14, 10), darkScreen);
      mic.position.set(-14, 2.78, -6.4);
      scene.add(mic);
    })();
    // Sofa along the far wall
    addBox(1.4, 0.75, 4.2, -17.0, 0.58, 1.2, deepPink, { solid: true });
    addBox(0.35, 1.4, 4.2, -17.6, 1.0, 1.2, deepPink, { solid: true });

    // 7. Great Room: a big empty room at the back for your own furniture
    //    (x = -18 to 10, z = -22 to -10, through the doorway in the second bedroom)
    addBox(28.4, 0.2, 12.2, -4, 0.1, -16, woodFloorMat, { castShadow: false });
    addBox(28.4, wallH, t, -4, wallY, -22, pinkWallExt, { solid: true, camBlock: true });
    addBox(t, wallH, 12, -18, wallY, -16, pinkWallExt, { solid: true, camBlock: true });
    addBox(t, wallH, 12, 10, wallY, -16, pinkWallExt, { solid: true, camBlock: true });
    addBox(29.2, 0.3, 12.0, -4, 5.75, -16.6, trimWhite, { camBlock: true });
    addBox(0.5, wallH, 0.5, -18.05, wallY, -22.05, trimWhite);
    addBox(0.5, wallH, 0.5, 10.05, wallY, -22.05, trimWhite);
    (function () {
      const r3 = new THREE.Mesh(new THREE.ConeGeometry(15.2, 3.2, 4), roofPink);
      r3.position.set(-4, 7.5, -16);
      r3.rotation.y = Math.PI / 4;
      r3.scale.set(1.4, 1, 0.62);
      r3.castShadow = true;
      scene.add(r3);
    })();
    addRoomLight(-4, -16);

    // 7b. The back of the Great Room is divided into three small bedrooms,
    //     one each for Dad, Holly and Mabel, now that none of them are too
    //     big to fit through a door. A strip along z = -14 stays open as a
    //     shared landing so you can walk into whichever room you want.
    addBox(t, wallH, 8, -8, wallY, -18, pinkWallExt, { solid: true, camBlock: true });
    addBox(t, wallH, 8, 1, wallY, -18, pinkWallExt, { solid: true, camBlock: true });
    (function () {
      const bed = (cx, cz) => {
        addBox(2.2, 0.75, 3.6, cx, 0.58, cz, trimWhite, { solid: true });
        addBox(2.0, 0.28, 2.7, cx, 1.0, cz + 0.45, cabinetPink);
        addBox(2.2, 1.5, 0.25, cx, 1.0, cz - 1.75, deepPink, { solid: true });
        addBox(1.3, 0.24, 0.6, cx, 1.02, cz - 1.2, trimWhite);
      };
      bed(-9.5, -18);     // Mabel's bed
      bed(-3.5, -16.5);   // Dad's bed (set a touch forward, clear of the display cabinet behind it)
      bed(5.5, -18);      // Holly's bed
      makeSignBoard(["Mabel's Room"], 4.2, 0.8, "#1c1b20", "#ffffff", 50, -13, 2.6, -14.3, false);
      makeSignBoard(["Dad's Room"], 4.2, 0.8, "#2c3e70", "#ffffff", 50, -3.5, 2.6, -14.3, false);
      makeSignBoard(["Holly's Room"], 4.2, 0.8, "#ff5fa2", "#ffffff", 50, 5.5, 2.6, -14.3, false);
    })();

    // Front Porch Bushes
    const bushMat = new THREE.MeshStandardMaterial({ color: 0x4b9342, roughness: 0.9 });
    addBox(1.5, 1.1, 1.2, -3.2, 0.55, 7.0, bushMat, { solid: true });
    addBox(1.5, 1.1, 1.2, 3.2, 0.55, 7.0, bushMat, { solid: true });

    // Blocky R6-Style Avatar
    const player = new THREE.Group();
    player.position.set(0, 0, 10.5);
    scene.add(player);

    const sstep = THREE.MathUtils.smoothstep;
    const mix = THREE.MathUtils.lerp;

    // Reusable ribbon bow (also used on the lamp post)
    function makeBow(mat) {
      const g = new THREE.Group();
      const loopGeo = new THREE.SphereGeometry(0.5, 18, 12);
      [-1, 1].forEach((s) => {
        const loop = new THREE.Mesh(loopGeo, mat);
        loop.scale.set(1, 0.62, 0.34);
        loop.position.set(s * 0.5, 0.04, 0);
        loop.rotation.z = s * 0.25;
        loop.castShadow = true;
        g.add(loop);
        const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.2, 0.85, 10), mat);
        tail.scale.z = 0.3;
        tail.position.set(s * 0.26, -0.5, 0);
        tail.rotation.z = s * 0.4;
        tail.castShadow = true;
        g.add(tail);
      });
      const knot = new THREE.Mesh(new THREE.SphereGeometry(0.2, 14, 10), mat);
      knot.scale.z = 0.8;
      g.add(knot);
      return g;
    }
    // Shared by every doll: eyelids that close for a blink
    const lidGeo = new THREE.SphereGeometry(1, 12, 8);
    const lashGeo = new THREE.BoxGeometry(1, 1, 1);
    const lashMat = new THREE.MeshStandardMaterial({ color: 0x16100e, roughness: 0.6 });
    // Each neighbour's expression and eye colour
    const FACES = {
      stella: { expr: "raised", eye: "#6a55b8" }, olivia: { expr: "grin", eye: "#6b4423" }, eve: { expr: "shy", eye: "#3a2a22" },
      coco: { expr: "beam", eye: "#3a2418" }, dotty: { expr: "dotty", eye: "#3f7fb5" }, poppy: { expr: "rosy", eye: "#3f7a4a" },
      freya: { expr: "cheeky", eye: "#5f7a3a" }, megan: { expr: "glam", eye: "#4a2e1c" }
    };
    // Builds a doll-style character into the given group. Used for Margot and the neighbours.
    function buildDoll(player, look) {
    // --- Avatar: rounded doll-style body, long centre-parted brunette hair with
    // blonde face-framing sections, white top, ruffle skirt, lace-top boots ---
    const SKIN = look.skin || "#cf9d80";
    const SKIN_C = new THREE.Color(SKIN);
    const skinMat = new THREE.MeshStandardMaterial({ color: SKIN_C, roughness: 0.55 });
    const whiteClothMat = new THREE.MeshStandardMaterial({ color: look.top, roughness: 0.7, side: THREE.DoubleSide });
    const skirtMat = new THREE.MeshStandardMaterial({ color: look.skirt, roughness: 0.7, side: THREE.DoubleSide });
    const bootMat = new THREE.MeshStandardMaterial({ color: 0x15110f, roughness: 0.42 });

    function addTo(parent, mesh, x, y, z) {
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      parent.add(mesh);
      return mesh;
    }

    // Open eyes and an expression of their own (Stella's raised eyebrow, Eve's shy smile, Olivia's big grin...)
    function paintOpenFace(ctx, cx) {
      const expr = look.expr;
      const lip = look.lips || "#c56f78";
      const raised = expr === "raised", shy = expr === "shy", glam = expr === "glam";
      const dot = (x, y, r) => {
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      };
      [-1, 1].forEach((s) => {
        // Blush
        const bx = cx + s * 78, by = 300;
        const g = ctx.createRadialGradient(bx, by, 2, bx, by, 40);
        g.addColorStop(0, "rgba(224,118,118," + (shy || expr === "rosy" ? 0.62 : 0.42) + ")");
        g.addColorStop(1, "rgba(224,118,118,0)");
        ctx.fillStyle = g;
        ctx.fillRect(bx - 44, by - 44, 88, 88);

        // Brows
        const lift = expr === "grin" || expr === "beam" || expr === "cheeky" || expr === "dotty" ? 5 : 0;
        let inner = 236 - lift, mid = 224 - lift, outer = 234 - lift;
        if (raised) {
          if (s > 0) { inner = 226; mid = 203; outer = 221; }
          else { inner = 241; mid = 234; outer = 239; }
        }
        if (shy) { inner = 229; mid = 225; outer = 238; }
        ctx.strokeStyle = "#4a2e20";
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(cx + s * 34, inner);
        ctx.quadraticCurveTo(cx + s * 62, mid, cx + s * 92, outer);
        ctx.stroke();

        // Open eye: white, iris, pupil and a sparkle, with the upper lid drawn over the top
        const ex = cx + s * 62, ey = 270;
        const drop = raised ? 7 : shy ? 3 : 0;
        const lidY = ey - 24 + drop * 2;
        ctx.fillStyle = "rgba(120,70,60,0.2)";
        ctx.beginPath();
        ctx.ellipse(ex, ey - 18, 27, 8, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.save();
        ctx.beginPath();
        ctx.ellipse(ex, ey, 22, 15.5, 0, 0, Math.PI * 2);
        ctx.clip();
        ctx.fillStyle = "#fbf7f2";
        ctx.fillRect(ex - 24, ey - 18, 48, 36);
        const gx = raised ? 4 : shy ? -3 : 0, gy = shy ? 4 : 1;
        ctx.fillStyle = look.eye || "#5a3a26";
        dot(ex + gx, ey + gy, 12);
        ctx.fillStyle = "#140c0a";
        dot(ex + gx, ey + gy, 5.8);
        ctx.fillStyle = "rgba(255,255,255,0.92)";
        dot(ex + gx - 4, ey + gy - 5, 3.4);
        ctx.fillStyle = SKIN;
        ctx.beginPath();
        ctx.moveTo(ex - s * 24, ey - 20);
        ctx.lineTo(ex - s * 24, ey - 1);
        ctx.quadraticCurveTo(ex, lidY, ex + s * 24, ey - 3);
        ctx.lineTo(ex + s * 24, ey - 20);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
        // Lash line with a little wing, and a few lashes
        ctx.strokeStyle = "#16100e";
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(ex - s * 23, ey - 1);
        ctx.quadraticCurveTo(ex, lidY, ex + s * 23, ey - 3);
        ctx.lineTo(ex + s * (glam ? 38 : 31), ey - (glam ? 15 : 10));
        ctx.stroke();
        ctx.lineWidth = 3;
        for (let i = 0; i < 3; i++) {
          const lx = ex + s * (9 + i * 6), ly = ey - 12 + drop + i * 2.5;
          ctx.beginPath();
          ctx.moveTo(lx, ly);
          ctx.lineTo(lx + s * (glam ? 7 : 5), ly - (glam ? 10 : 7));
          ctx.stroke();
        }
        ctx.strokeStyle = "rgba(110,65,55,0.45)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(ex - s * 20, ey + 7);
        ctx.quadraticCurveTo(ex, ey + 19, ex + s * 21, ey + 6);
        ctx.stroke();

        // Freckles
        if (expr === "dotty" || expr === "cheeky") {
          ctx.fillStyle = "rgba(150,90,60,0.5)";
          [[40, 292], [52, 300], [64, 291], [75, 301], [57, 310]].forEach(([fx, fy]) => dot(cx + s * fx, fy, 2.6));
        }
      });
      // Dotty always has a dab of paint on her cheek
      if (expr === "dotty") {
        ctx.fillStyle = "#e23b4e";
        dot(cx - 84, 322, 6);
        dot(cx - 74, 330, 3);
      }

      // Nose hint
      ctx.strokeStyle = "rgba(150,95,75,0.5)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(cx, 300, 6, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.stroke();

      const ly = 332;
      ctx.lineCap = "round";
      if (expr === "grin" || expr === "cheeky") {
        // Big open grin with teeth
        const w = expr === "grin" ? 37 : 30, deep = expr === "grin" ? 44 : 34;
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(cx - w, ly - 8);
        ctx.quadraticCurveTo(cx, ly + 2, cx + w, ly - 8);
        ctx.quadraticCurveTo(cx, ly + deep, cx - w, ly - 8);
        ctx.closePath();
        ctx.fillStyle = "#7a2a35";
        ctx.fill();
        ctx.clip();
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(cx - w, ly - 10, w * 2, 15);
        ctx.fillStyle = "#e07a86";
        ctx.beginPath();
        ctx.ellipse(cx, ly + deep * 0.52, w * 0.4, 8, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        ctx.strokeStyle = lip;
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(cx - w, ly - 8);
        ctx.quadraticCurveTo(cx, ly + 2, cx + w, ly - 8);
        ctx.quadraticCurveTo(cx, ly + deep, cx - w, ly - 8);
        ctx.stroke();
      } else if (shy) {
        // Small, shy closed smile
        ctx.strokeStyle = lip;
        ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.moveTo(cx - 17, ly - 4);
        ctx.quadraticCurveTo(cx, ly + 9, cx + 17, ly - 4);
        ctx.stroke();
        ctx.strokeStyle = "#8c434e";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(cx - 17, ly - 4);
        ctx.quadraticCurveTo(cx, ly + 7, cx + 17, ly - 4);
        ctx.stroke();
      } else if (raised) {
        // A smirk, one corner up
        ctx.fillStyle = lip;
        ctx.beginPath();
        ctx.moveTo(cx - 30, ly + 3);
        ctx.quadraticCurveTo(cx - 14, ly - 16, cx, ly - 8);
        ctx.quadraticCurveTo(cx + 16, ly - 20, cx + 33, ly - 10);
        ctx.quadraticCurveTo(cx + 4, ly + 26, cx - 30, ly + 3);
        ctx.fill();
        ctx.strokeStyle = "#8c434e";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(cx - 28, ly + 3);
        ctx.quadraticCurveTo(cx + 2, ly + 6, cx + 31, ly - 10);
        ctx.stroke();
      } else {
        // Full glossy lips; a wider, upturned smile for the beaming ones
        const wide = expr === "beam" || expr === "dotty" || expr === "rosy";
        const w = wide ? 41 : 36, up = wide ? 8 : 2;
        ctx.fillStyle = lip;
        ctx.beginPath();
        ctx.moveTo(cx - w, ly - up);
        ctx.quadraticCurveTo(cx - 18, ly - 20, cx, ly - 10);
        ctx.quadraticCurveTo(cx + 18, ly - 20, cx + w, ly - up);
        ctx.quadraticCurveTo(cx, ly + 36, cx - w, ly - up);
        ctx.fill();
        ctx.strokeStyle = "#8c434e";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(cx - w + 2, ly - up);
        ctx.quadraticCurveTo(cx, ly + 11, cx + w - 2, ly - up);
        ctx.stroke();
        ctx.fillStyle = "rgba(255,255,255,0.4)";
        ctx.beginPath();
        ctx.ellipse(cx, ly + 16, 13, 4, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Face is painted onto a sphere map; the front of the head sits at u = 0.25
    function makeAvatarFaceTexture() {
      const c = document.createElement("canvas");
      c.width = 1024;
      c.height = 512;
      const ctx = c.getContext("2d");
      ctx.fillStyle = SKIN;
      ctx.fillRect(0, 0, 1024, 512);
      const cx = 256;
      ctx.translate(cx, 292);
      ctx.scale(1.3, 1.3);
      ctx.translate(-cx, -292);

      if (look.male) {
        // Open eyes and a friendly smile
        [-1, 1].forEach((s) => {
          ctx.strokeStyle = "#2a1a14";
          ctx.lineCap = "round";
          ctx.lineWidth = 7;
          ctx.beginPath();
          ctx.moveTo(cx + s * 38, 240);
          ctx.quadraticCurveTo(cx + s * 62, 230, cx + s * 86, 240);
          ctx.stroke();
          ctx.fillStyle = "#1a1210";
          ctx.beginPath();
          ctx.ellipse(cx + s * 60, 270, 11, 14, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "rgba(255,255,255,0.85)";
          ctx.beginPath();
          ctx.arc(cx + s * 60 - 4, 265, 4, 0, Math.PI * 2);
          ctx.fill();
        });
        ctx.strokeStyle = "#5a2f24";
        ctx.lineCap = "round";
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.arc(cx, 306, 30, 0.15 * Math.PI, 0.85 * Math.PI);
        ctx.stroke();
        return new THREE.CanvasTexture(c);
      }

      if (look.expr) {
        paintOpenFace(ctx, cx);
        return new THREE.CanvasTexture(c);
      }

      [-1, 1].forEach((s) => {
        // Blush
        const bx = cx + s * 78, by = 300;
        const g = ctx.createRadialGradient(bx, by, 2, bx, by, 40);
        g.addColorStop(0, "rgba(224,118,118,0.42)");
        g.addColorStop(1, "rgba(224,118,118,0)");
        ctx.fillStyle = g;
        ctx.fillRect(bx - 44, by - 44, 88, 88);

        // Brows
        ctx.strokeStyle = "#4a2e20";
        ctx.lineCap = "round";
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(cx + s * 34, 236);
        ctx.quadraticCurveTo(cx + s * 62, 224, cx + s * 92, 234);
        ctx.stroke();

        // Closed eyes: a heavy lash line with a wing and separate lashes
        const ex = cx + s * 62, ey = 270;
        ctx.strokeStyle = "#16100e";
        ctx.lineWidth = 8;
        ctx.beginPath();
        ctx.moveTo(ex - s * 26, ey - 4);
        ctx.quadraticCurveTo(ex, ey + 14, ex + s * 26, ey - 2);
        ctx.lineTo(ex + s * 38, ey - 12);
        ctx.stroke();
        ctx.lineWidth = 3.5;
        for (let i = 0; i < 6; i++) {
          const t = i / 5;
          const lx = ex - s * 22 + s * 46 * t;
          const ly = ey + 8 - Math.abs(t - 0.45) * 14;
          ctx.beginPath();
          ctx.moveTo(lx, ly);
          ctx.lineTo(lx + s * (3 + t * 8), ly + 12 - t * 4);
          ctx.stroke();
        }
        // Soft eyeshadow
        ctx.fillStyle = "rgba(120,70,60,0.22)";
        ctx.beginPath();
        ctx.ellipse(ex, ey - 8, 28, 10, 0, 0, Math.PI * 2);
        ctx.fill();
      });

      // Nose hint
      ctx.strokeStyle = "rgba(150,95,75,0.5)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(cx, 300, 6, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.stroke();

      // Full glossy lips
      const ly = 332;
      ctx.fillStyle = look.lips || "#c56f78";
      ctx.beginPath();
      ctx.moveTo(cx - 36, ly);
      ctx.quadraticCurveTo(cx - 18, ly - 22, cx, ly - 12);
      ctx.quadraticCurveTo(cx + 18, ly - 22, cx + 36, ly);
      ctx.quadraticCurveTo(cx, ly + 34, cx - 36, ly);
      ctx.fill();
      ctx.strokeStyle = "#8c434e";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(cx - 34, ly);
      ctx.quadraticCurveTo(cx, ly + 7, cx + 34, ly);
      ctx.stroke();
      ctx.fillStyle = "rgba(255,255,255,0.4)";
      ctx.beginPath();
      ctx.ellipse(cx, ly + 13, 13, 4, 0, 0, Math.PI * 2);
      ctx.fill();
      return new THREE.CanvasTexture(c);
    }

    // Fine light/dark strands; multiplied by per-vertex hair colour
    function makeStrandTexture() {
      const c = document.createElement("canvas");
      c.width = 256;
      c.height = 64;
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#e9e9e9";
      ctx.fillRect(0, 0, 256, 64);
      let seed = 11;
      const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      for (let x = 0; x < 256; ) {
        const w = 1 + rnd() * 5;
        const v = rnd();
        ctx.fillStyle = v < 0.5 ? "rgba(0,0,0," + (0.08 + rnd() * 0.3) + ")" : "rgba(255,255,255," + (rnd() * 0.5) + ")";
        ctx.fillRect(x, 0, w, 64);
        x += w;
      }
      const tex = new THREE.CanvasTexture(c);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      return tex;
    }

    function makeBootLaceTexture() {
      const c = document.createElement("canvas");
      c.width = 256;
      c.height = 128;
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#15110f";
      ctx.fillRect(0, 0, 256, 128);
      ctx.strokeStyle = "#9c7f55";
      ctx.lineWidth = 2.5;
      for (let y = 8; y < 112; y += 20) {
        ctx.beginPath();
        ctx.moveTo(112, y); ctx.lineTo(144, y + 20);
        ctx.moveTo(144, y); ctx.lineTo(112, y + 20);
        ctx.stroke();
      }
      ctx.strokeStyle = "#3a2c25";
      ctx.strokeRect(106, 2, 44, 124);
      return new THREE.CanvasTexture(c);
    }

    function makeLaceBandTexture() {
      const c = document.createElement("canvas");
      c.width = 128;
      c.height = 32;
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#4b342b";
      ctx.fillRect(0, 0, 128, 32);
      ctx.fillStyle = "#7a5a4a";
      for (let x = 4; x < 128; x += 8) {
        ctx.beginPath(); ctx.arc(x, 6, 3, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(x + 4, 17, 2.2, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(x, 27, 3, 0, Math.PI * 2); ctx.fill();
      }
      const tex = new THREE.CanvasTexture(c);
      tex.wrapS = THREE.RepeatWrapping;
      tex.repeat.set(3, 1);
      return tex;
    }

    // ---- Head ----
    const HEAD_Y = 2.74;
    const headGroup = new THREE.Group();
    player.add(headGroup);
    const head = addTo(headGroup,
      new THREE.Mesh(new THREE.SphereGeometry(0.62, 40, 28),
        new THREE.MeshStandardMaterial({ map: makeAvatarFaceTexture(), roughness: 0.5 })),
      0, HEAD_Y, 0);
    head.scale.set(1, 0.93, 0.95);
    // Eyelids sit just over the painted eyes and only show for the moment of a blink
    const lids = [-1, 1].map((s) => {
      const a = s * (look.male ? 0.479 : 0.4945);
      const lid = new THREE.Mesh(lidGeo, skinMat);
      lid.position.set(Math.sin(a) * 0.628, -0.03, Math.cos(a) * 0.628);
      lid.rotation.y = a;
      lid.scale.set(0.135, 0.1, 0.03);
      const lash = new THREE.Mesh(lashGeo, lashMat);
      lash.position.set(0, -0.72, 0.85);
      lash.scale.set(1.7, 0.14, 0.5);
      lid.add(lash);
      lid.visible = false;
      head.add(lid);
      return lid;
    });

    // ---- Hair ----
    const HAIR_DARK = new THREE.Color(look.hair);
    const HAIR_DEEP = new THREE.Color(look.hairDeep);
    const HAIR_BLONDE = new THREE.Color(look.hairFront);
    const strandTex = makeStrandTexture();
    const hairMat = new THREE.MeshStandardMaterial({
      map: strandTex, vertexColors: true, side: THREE.DoubleSide, roughness: 0.5
    });

    // How far the hair curtain is open at the front (half-angle), by height.
    // side = +1 keeps a long swoop forward over the shoulder; side = -1 tucks behind.
    function hairOpening(y, side) {
      const P = Math.PI;
      if (y >= 3.3) return 0.012 * P;
      if (y > 2.85) return mix(0.2 * P, 0.012 * P, sstep(y, 2.85, 3.3));
      if (y > 2.25) return mix(0.25 * P, 0.2 * P, sstep(y, 2.25, 2.85));
      const tucked = side > 0 ? 0.34 * P : 0.56 * P;
      return mix(tucked, 0.25 * P, sstep(y, 1.75, 2.25));
    }

    (function buildHair() {
      const profile = new THREE.SplineCurve([
        new THREE.Vector2(0.06, 3.46), new THREE.Vector2(0.34, 3.41), new THREE.Vector2(0.58, 3.2),
        new THREE.Vector2(0.70, 2.95), new THREE.Vector2(0.75, 2.7), new THREE.Vector2(0.78, 2.4),
        new THREE.Vector2(0.84, 1.9), new THREE.Vector2(0.92, 1.4), new THREE.Vector2(0.95, 0.98),
        new THREE.Vector2(0.84, 0.62)
       ]).getPoints(40).filter((q) => q.y >= (look.hairMinY || 0));
      const COLS = 72;
      const pos = [], col = [], uv = [], idx = [];
      const tmp = new THREE.Color();
      for (let i = 0; i < profile.length; i++) {
        const r = profile[i].x;
        const y0 = profile[i].y;
        const aR = hairOpening(y0, 1);
        const aL = hairOpening(y0, -1);
        const hem = sstep(i, profile.length - 6, profile.length - 1);
        for (let j = 0; j <= COLS; j++) {
          const t = j / COLS;
          const phi = aR + (Math.PI * 2 - aL - aR) * t;
          // Gentle waves so it reads as locks rather than a shell
          const wave = 1 + 0.035 * Math.sin(j * 0.9) * sstep(3.1 - y0, 0, 1.2);
          const x = r * wave * Math.sin(phi);
          const z = r * wave * Math.cos(phi) * 0.95 - 0.06;
          const y = y0 - hem * (0.06 + 0.04 * Math.sin(j * 1.9) + 0.05 * Math.sin(j * 0.6));
          pos.push(x, y, z);
          uv.push(t * 7, i / (profile.length - 1));
          // Blonde front sections fading to brunette at the back, dark at the roots
          const edge = Math.min(t, 1 - t);
          let blonde = 1 - sstep(edge, 0.05, 0.15);
          blonde *= 1 - sstep(y0, 3.22, 3.42);
          tmp.copy(HAIR_DARK).lerp(HAIR_DEEP, sstep(edge, 0.2, 0.5) * 0.6).lerp(HAIR_BLONDE, blonde);
          col.push(tmp.r, tmp.g, tmp.b);
        }
      }
      const W = COLS + 1;
      for (let i = 0; i < profile.length - 1; i++) {
        for (let j = 0; j < COLS; j++) {
          const a0 = i * W + j, b0 = a0 + 1, c0 = a0 + W, d0 = c0 + 1;
          idx.push(a0, c0, b0, b0, c0, d0);
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
      geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      addTo(headGroup, new THREE.Mesh(geo, hairMat), 0, 0, 0);
    })();

    // Loose face-framing locks
    function makeLock(pts, width, colour) {
      const curve = new THREE.CatmullRomCurve3(pts.map((q) => new THREE.Vector3(q[0], q[1], q[2])));
      const N = 34;
      const pos = [], uv = [], idx = [];
      const T = new THREE.Vector3(), Nv = new THREE.Vector3(), S = new THREE.Vector3();
      for (let i = 0; i <= N; i++) {
        const t = i / N;
        const pt = curve.getPoint(t);
        curve.getTangent(t, T);
        Nv.set(pt.x, 0, pt.z + 0.06).normalize();
        S.crossVectors(T, Nv).normalize();
        const w = width * (1 - 0.75 * t * t * t) * (0.45 + 0.55 * sstep(t, 0, 0.15));
        for (let k = -2; k <= 2; k++) {
          const f = k / 2;
          const bulge = 0.07 * (1 - f * f);
          pos.push(
            pt.x + S.x * w * 0.5 * f + Nv.x * bulge,
            pt.y + S.y * w * 0.5 * f,
            pt.z + S.z * w * 0.5 * f + Nv.z * bulge
          );
          uv.push(0.13 + (f + 1) * 0.5 * width * 1.4, t);
        }
      }
      for (let i = 0; i < N; i++) {
        for (let k = 0; k < 4; k++) {
          const a0 = i * 5 + k, b0 = a0 + 1, c0 = a0 + 5, d0 = c0 + 1;
          idx.push(a0, c0, b0, b0, c0, d0);
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      const mat = new THREE.MeshStandardMaterial({ map: strandTex, color: colour, roughness: 0.5, side: THREE.DoubleSide });
      return addTo(headGroup, new THREE.Mesh(geo, mat), 0, 0, 0);
    }
    const BLONDE_HEX = look.hairFront, BLONDE_WARM = look.hairFront2;
    if (look.locks !== false) {
    // Long swoop down the front on one side
    makeLock([[0.04, 3.42, 0.34], [0.4, 3.15, 0.58], [0.68, 2.62, 0.5], [0.62, 2.05, 0.44], [0.52, 1.5, 0.46], [0.44, 0.98, 0.52]], 0.4, BLONDE_HEX);
    makeLock([[0.06, 3.42, 0.3], [0.54, 3.1, 0.46], [0.8, 2.5, 0.3], [0.8, 1.9, 0.28], [0.74, 1.4, 0.34], [0.66, 0.9, 0.4]], 0.34, BLONDE_WARM);
    // Shorter section that frames the other cheek and falls behind the shoulder
    makeLock([[-0.04, 3.42, 0.34], [-0.42, 3.14, 0.57], [-0.7, 2.6, 0.46], [-0.74, 2.1, 0.32], [-0.72, 1.6, 0.24]], 0.36, BLONDE_HEX);
    makeLock([[-0.06, 3.42, 0.3], [-0.56, 3.08, 0.44], [-0.82, 2.46, 0.24], [-0.86, 1.86, 0.1], [-0.86, 1.3, 0.02]], 0.3, BLONDE_WARM);

    }

    // ---- Torso: curved waist, white top with a scooped neckline ----
    const torso = (function buildTorso() {
      const prof = new THREE.SplineCurve([
        new THREE.Vector2(0.4, 0.98), new THREE.Vector2(0.39, 1.14), new THREE.Vector2(look.male ? 0.38 : 0.29, 1.4),
        new THREE.Vector2(0.34, 1.6), new THREE.Vector2(0.42, 1.8), new THREE.Vector2(0.4, 1.94),
        new THREE.Vector2(0.3, 2.06), new THREE.Vector2(0.15, 2.12), new THREE.Vector2(0.12, 2.3)
      ]).getPoints(44);
      const geo = new THREE.LatheGeometry(prof, 44);
      const p = geo.attributes.position;
      const colours = [];
      const white = new THREE.Color(look.top);
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
        const ang = Math.abs(Math.atan2(x, z));
        const scoop = look.male ? 2.03 : 1.97 - 0.2 * (1 - sstep(ang, 0.5, 1.0));
        const c = y > scoop ? SKIN_C : white;
        colours.push(c.r, c.g, c.b);
      }
      geo.setAttribute("color", new THREE.Float32BufferAttribute(colours, 3));
      const m = addTo(player, new THREE.Mesh(geo,
        new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.65 })), 0, 0, 0);
      m.scale.z = 0.72;
      return m;
    })();

    // ---- Ruffle skirt ----
    function paintTop(hex) {
      const c = new THREE.Color(hex);
      const g = torso.geometry;
      const p = g.attributes.position, col = g.attributes.color;
      for (let i = 0; i < p.count; i++) {
        const ang = Math.abs(Math.atan2(p.getX(i), p.getZ(i)));
        const scoop = look.male ? 2.03 : 1.97 - 0.2 * (1 - sstep(ang, 0.5, 1.0));
        const use = p.getY(i) > scoop ? SKIN_C : c;
        col.setXYZ(i, use.r, use.g, use.b);
      }
      col.needsUpdate = true;
    }

    function makeRuffle(rTop, rBot, yTop, yBot, waves, amp) {
      const h = yTop - yBot;
      const geo = new THREE.CylinderGeometry(rTop, rBot, h, 96, 8, true);
      const p = geo.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
        const t = (h / 2 - y) / h;
        const ang = Math.atan2(x, z);
        const k = 1 + amp * t * Math.sin(waves * ang) + 0.12 * t * t;
        p.setXYZ(i, x * k, y + amp * 0.6 * t * Math.cos(waves * ang), z * k * 0.9);
      }
      geo.computeVertexNormals();
      return addTo(player, new THREE.Mesh(geo, skirtMat), 0, (yTop + yBot) / 2, 0);
    }
    const skirtParts = [];
    let dressTier = null;
    if (!look.trousers) {
      skirtParts.push(makeRuffle(0.38, 0.56, 1.16, 0.98, 11, 0.09), makeRuffle(0.4, 0.68, 1.08, 0.82, 13, 0.1));
      dressTier = makeRuffle(0.46, 0.84, 0.96, 0.44, 15, 0.07);
      dressTier.visible = false;
    }

    const waistBow = makeBow(whiteClothMat);
    waistBow.scale.setScalar(0.2);
    waistBow.position.set(0, 1.12, 0.36);
    if (!look.trousers) player.add(waistBow);

    // ---- Arms ----
    function makeArm(side) {
      const pivot = new THREE.Group();
      pivot.position.set(side * 0.5, 2.0, 0);
      const tilt = new THREE.Group();
      tilt.rotation.z = side * 0.13;
      pivot.add(tilt);
      addTo(tilt, new THREE.Mesh(new THREE.SphereGeometry(0.17, 16, 12), whiteClothMat), 0, 0, 0);
      addTo(tilt, new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.14, 0.8, 16), whiteClothMat), 0, -0.4, 0);
      const hand = addTo(tilt, new THREE.Mesh(new THREE.SphereGeometry(0.15, 16, 12), skinMat), 0, -0.88, 0);
      hand.scale.y = 1.15;
      player.add(pivot);
      return pivot;
    }

    // ---- Legs ----
    const laceBandMat = new THREE.MeshStandardMaterial({ map: makeLaceBandTexture(), roughness: 0.85 });
    const bootShaftMat = new THREE.MeshStandardMaterial({ map: makeBootLaceTexture(), roughness: 0.42 });
    const legSkin = new THREE.MeshStandardMaterial({ color: look.trousers ? look.trousers : SKIN, roughness: look.trousers ? 0.8 : 0.55 });
    const bands = [];
    const shafts = [];
    function makeLeg(side) {
      const pivot = new THREE.Group();
      pivot.position.set(side * 0.29, 1.0, 0);
      addTo(pivot, new THREE.Mesh(new THREE.SphereGeometry(0.26, 16, 12), legSkin), 0, 0, 0);
      addTo(pivot, new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.25, 0.5, 20), legSkin), 0, -0.25, 0);
      const band = addTo(pivot, new THREE.Mesh(new THREE.CylinderGeometry(0.265, 0.275, 0.14, 20), laceBandMat), 0, -0.44, 0);
      band.visible = !look.trousers;
      bands.push(band);
      shafts.push(addTo(pivot, new THREE.Mesh(
        new THREE.CylinderGeometry(0.28, 0.3, 0.4, 22, 1, false, Math.PI), look.trousers ? bootMat : bootShaftMat), 0, -0.7, 0));
      const foot = addTo(pivot, new THREE.Mesh(new THREE.SphereGeometry(0.31, 18, 12), bootMat), 0, -0.84, 0.1);
      foot.scale.set(1, 0.55, 1.4);
      const sole = addTo(pivot, new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.33, 0.1, 22), bootMat), 0, -0.95, 0.1);
      sole.scale.z = 1.4;
      player.add(pivot);
      return pivot;
    }

    // Optional tiara
    if (look.tiara) {
      const tMat = new THREE.MeshStandardMaterial({ color: look.tiara, metalness: 0.8, roughness: 0.25 });
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.035, 8, 24), tMat);
      band.rotation.x = Math.PI / 2;
      addTo(headGroup, band, 0, 3.44, 0.02);
      for (let i = -2; i <= 2; i++) {
        const spike = new THREE.Mesh(new THREE.ConeGeometry(0.06, i === 0 ? 0.3 : 0.2, 8), tMat);
        const ang = i * 0.45;
        addTo(headGroup, spike, Math.sin(ang) * 0.3, 3.44 + (i === 0 ? 0.17 : 0.12), 0.02 + Math.cos(ang) * 0.3);
      }
    }

    const LA = makeArm(-1), RA = makeArm(1), LL = makeLeg(-1), RL = makeLeg(1);
    let accMeshes = [];
    return {
      group: player, leftArm: LA, rightArm: RA, leftLeg: LL, rightLeg: RL,
      head: headGroup, torso, lids,
      // o: { top, skirt (null hides it), trousers (null = bare legs), dress, shoes }
      setOutfit(o) {
        whiteClothMat.color.set(o.top);
        paintTop(o.top);
        skirtMat.color.set(o.skirt != null ? o.skirt : o.top);
        skirtParts.forEach((m2) => (m2.visible = o.skirt != null));
        if (dressTier) dressTier.visible = !!o.dress;
        legSkin.color.set(o.trousers != null ? o.trousers : SKIN);
        bands.forEach((b2) => (b2.visible = o.trousers == null));
        const custom = o.shoes != null;
        bootMat.color.set(custom ? o.shoes : 0x15110f);
        shafts.forEach((s2) => (s2.material = custom ? bootMat : bootShaftMat));
      },
      // items: [{ kind: "necklace" | "earrings" | "bracelet" | "tiara" | "bag", hex }]
      setAccessories(items) {
        accMeshes.forEach((m2) => m2.parent && m2.parent.remove(m2));
        accMeshes = [];
        const put = (parent, geo, hex, x, y, z, metal) => {
          const m2 = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: hex, metalness: metal ? 0.75 : 0, roughness: metal ? 0.25 : 0.6 }));
          m2.position.set(x, y, z);
          m2.castShadow = true;
          parent.add(m2);
          accMeshes.push(m2);
          return m2;
        };
        items.forEach((it) => {
          if (it.kind === "necklace") {
            put(player, new THREE.TorusGeometry(0.21, 0.028, 8, 24), it.hex, 0, 2.05, 0.05, true).rotation.x = 1.2;
            put(player, new THREE.SphereGeometry(0.065, 10, 8), it.hex, 0, 1.93, 0.27, true);
          } else if (it.kind === "earrings") {
            put(headGroup, new THREE.SphereGeometry(0.075, 10, 8), it.hex, -0.46, 2.42, 0.45, true);
            put(headGroup, new THREE.SphereGeometry(0.075, 10, 8), it.hex, 0.46, 2.42, 0.45, true);
          } else if (it.kind === "bracelet") {
            put(RA.children[0], new THREE.TorusGeometry(0.165, 0.04, 8, 20), it.hex, 0, -0.7, 0, true).rotation.x = Math.PI / 2;
          } else if (it.kind === "tiara") {
            put(headGroup, new THREE.TorusGeometry(0.3, 0.035, 8, 24), it.hex, 0, 3.44, 0.02, true).rotation.x = Math.PI / 2;
            for (let i = -2; i <= 2; i++) {
              put(headGroup, new THREE.ConeGeometry(0.06, i === 0 ? 0.3 : 0.2, 8), it.hex,
                Math.sin(i * 0.45) * 0.3, 3.44 + (i === 0 ? 0.17 : 0.12), 0.02 + Math.cos(i * 0.45) * 0.3, true);
            }
          } else if (it.kind === "bag") {
            const arm = LA.children[0];
            put(arm, new THREE.BoxGeometry(0.46, 0.36, 0.2), it.hex, 0, -1.25, 0, false);
            put(arm, new THREE.TorusGeometry(0.17, 0.028, 8, 18), it.hex, 0, -1.02, 0, false);
            put(arm, new THREE.SphereGeometry(0.045, 8, 6), 0xf7d060, 0, -1.2, 0.11, true);
          }
        });
      }
    };
    }

    const MARGOT_LOOK = {
      expr: "smile", eye: "#5b3a29",
      top: 0xf8f6f3, skirt: 0xf8f6f3,
      hair: 0x33201a, hairDeep: 0x1f1310, hairFront: 0xdcbb9f, hairFront2: 0xc9a686
    };
    const margotDoll = buildDoll(player, MARGOT_LOOK);
    const leftArm = margotDoll.leftArm;
    const rightArm = margotDoll.rightArm;
    const leftLeg = margotDoll.leftLeg;
    const rightLeg = margotDoll.rightLeg;

    // Controls and Camera State
    const keys = {};
    let camYaw = 0;
    let camPitch = 0.25;
    let camDist = 9.5;
    let isDragging = false;
    let lastMouseX = 0;
    let lastMouseY = 0;
    let shiftLock = false;
    let running = false; // toggled by pressing Shift - sprint on/off

    const velocity = new THREE.Vector3();
    let onGround = true;
    let walkPhase = 0;

    const crosshairEl = document.getElementById("crosshair");
    const promptEl = document.getElementById("prompt");
    const roomTagEl = document.getElementById("roomTag");
    const raycaster = new THREE.Raycaster();
    const mouseNDC = new THREE.Vector2();

    // A panel (arcade, wardrobe, a shop, a chat...) has its own focus/input right now,
    // so the 3D view's own controls should sit still rather than carry on reading
    // keys or mouse drags meant for that panel.
    function uiPanelOpen() {
      return !!(wardrobeOpen || decorOpen || shopOpen || cabinetOpen || arcadeOpen || talkingTo || gig || dance || trade || quiz || placing || paused);
    }
    // Whenever focus leaves this window - most commonly because the Arcade's game
    // opened in its own iframe and grabbed it - any key or mouse-drag state Margot
    // was mid-way through gets dropped here. Otherwise a key can get stuck "held
    // down" forever (since its keyup never reaches us), and a half-finished mouse
    // drag can snap the camera hard the next time the mouse moves, which is what
    // made the view flip to looking straight down after leaving the Arcade.
    function releaseControls() {
      for (const k in keys) keys[k] = false;
      isDragging = false;
      if (document.pointerLockElement) document.exitPointerLock();
    }
    window.addEventListener("blur", releaseControls);
    document.addEventListener("pointerlockchange", () => {
      shiftLock = document.pointerLockElement === renderer.domElement;
      crosshairEl.style.display = shiftLock ? "block" : "none";
      isDragging = false;
    });

    window.addEventListener("keydown", (e) => {
      if (document.activeElement === chatInput) return;
      if (titleScreenEl.style.display !== "none") return;
      if (e.code === "Enter" || e.code === "NumpadEnter") {
        e.preventDefault();
        setPaused(!paused);
        return;
      }
      if (paused) {
        if (e.code === "Escape") setPaused(false);
        return;
      }
      if (e.code === "Slash" || e.code === "KeyT") {
        e.preventDefault();
        openChat();
        return;
      }
      if (e.code === "Escape") {
        if (quiz) closeQuiz();
        if (listening) stopListening();
        if (cabinetOpen) closeCabinet();
        if (arcadeOpen) closeArcade();
        if (trade) closeTrade();
        else if (talkingTo && !shopOpen) endConvo();
        if (bagOpen) toggleBag(false);
      }
      keys[e.code] = true;
      usingPad = false;
      if (e.code === "Space" && !e.repeat && sitting) standUp();
      if (e.code === "Space" && !e.repeat) {
        if (dance) danceHit();
        gigTap();
      }
      if (e.code === "KeyR" && placing) placing.rot += Math.PI / 4;
      if (e.code === "Escape") {
        if (placing) cancelPlacing();
        if (wardrobeOpen) toggleWardrobe(false);
        if (decorOpen) toggleDecor(false);
      }
      if (e.code === "KeyC" && !e.repeat) margotSays();
      if (e.code === "KeyV" && !e.repeat) toggleMicTalk();
      if (e.code === "Escape" && shopOpen) closeShop();
      if (/^Digit[1-9]$/.test(e.code) && !e.repeat) onDigit(Number(e.code.charAt(5)));
      if ((e.code === "ShiftLeft" || e.code === "ShiftRight") && !e.repeat && !uiPanelOpen()) {
        running = !running;
        toast(running ? "Running!" : "Walking", 1000);
      }
      if (e.code === "KeyE" && !e.repeat) {
        interact();
        if (document.activeElement === chatInput) e.preventDefault();
      }
      if (e.code === "KeyF" && !e.repeat) petDog();
      if (e.code === "Space" && !e.repeat && driving) exitCar();
      if (e.code === "Space" && !e.repeat && flying) exitPlane();
      if (e.code === "KeyL" && !e.repeat && flying) startAutoland();
      if (e.code === "KeyI") camDist = Math.max(0.4, camDist - 1.5);
      if (e.code === "KeyO") camDist = Math.min(22, camDist + 1.5);
    });

    window.addEventListener("keyup", (e) => {
      keys[e.code] = false;
    });

    renderer.domElement.addEventListener("contextmenu", (e) => e.preventDefault());

    renderer.domElement.addEventListener("mousedown", (e) => {
      usingPad = false;
      if (e.button === 2) {
        isDragging = true;
        lastMouseX = e.clientX;
        lastMouseY = e.clientY;
      } else if (e.button === 0) {
        // Click to open/close front door, pet the dog, or - like Roblox - just
        // grab the mouse so moving it looks you around, up/down and all the way round
        mouseNDC.x = (e.clientX / window.innerWidth) * 2 - 1;
        mouseNDC.y = -(e.clientY / window.innerHeight) * 2 + 1;
        raycaster.setFromCamera(mouseNDC, camera);
        raycaster.far = Infinity;
        if (raycaster.intersectObject(dog, true).length > 0 && petDog()) return;
        const hits = raycaster.intersectObject(doorMesh);
        if (hits.length > 0 && hits[0].distance < 12) {
          toggleDoor();
          return;
        }
        if (!document.pointerLockElement && renderer.domElement.requestPointerLock && !uiPanelOpen()) {
          renderer.domElement.requestPointerLock();
        }
      }
    });

    window.addEventListener("mouseup", (e) => {
      if (e.button === 2) isDragging = false;
    });

    window.addEventListener("mousemove", (e) => {
      if (document.pointerLockElement === renderer.domElement) {
        camYaw -= e.movementX * 0.004;
        camPitch = Math.max(-1.1, Math.min(1.25, camPitch + e.movementY * 0.004));
      } else if (isDragging) {
        const dx = e.clientX - lastMouseX;
        const dy = e.clientY - lastMouseY;
        lastMouseX = e.clientX;
        lastMouseY = e.clientY;
        camYaw -= dx * 0.006;
        camPitch = Math.max(-1.1, Math.min(1.25, camPitch + dy * 0.006));
      }
    });

    window.addEventListener("wheel", (e) => {
      camDist = Math.max(0.4, Math.min(22, camDist + e.deltaY * 0.01));
    }, { passive: true });

    // HUD Buttons
    // Day / night cycle: one full day takes about five minutes
    const DAY_SECONDS = 300;
    let isNight = false;
    let dayHour = 9;      // 0 - 24
    let dayCount = 1;
    let sleeping = false;
    const timeBtn = document.getElementById("timeBtn");
    const clockEl = document.getElementById("clockText");
    const SKY_DAY = new THREE.Color(0x9ad8ff);
    const SKY_NIGHT = new THREE.Color(0x11182b);
    const SKY_DUSK = new THREE.Color(0xffa27a);
    const _sky = new THREE.Color();
    const SKY_TOP_DAY = new THREE.Color(0x4a90d9);
    const SKY_TOP_NIGHT = new THREE.Color(0x05060e);
    const SKY_TOP_DUSK = new THREE.Color(0x7a5a8a);
    const _skyTop = new THREE.Color();
    let lastClockText = "";

    // Day 1 is a Friday. The concert hall is open every day
    const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    function weekdayIndex() {
      return (dayCount + 3) % 7;
    }
    function isConcertDay() {
      return true;
    }

    function isBedtime() {
      return dayHour >= 20 || dayHour < 6;
    }

    function daylightAt(h) {
      if (h >= 7 && h <= 19) return 1;
      if (h > 5 && h < 7) return sstep((h - 5) / 2, 0, 1);
      if (h > 19 && h < 21) return 1 - sstep((h - 19) / 2, 0, 1);
      return 0;
    }

    function advanceTime(hours) {
      const before = dayHour;
      dayHour += hours;
      if (before < 6 && dayHour >= 6) dayCount++;
      if (dayHour >= 24) {
        dayHour -= 24;
        if (dayHour >= 6) dayCount++;
      }
    }

    function applyTime() {
      const d = daylightAt(dayHour);
      isNight = d < 0.5;
      _sky.copy(SKY_NIGHT).lerp(SKY_DAY, d).lerp(SKY_DUSK, 4 * d * (1 - d) * 0.5);
      scene.background.copy(_sky);
      scene.fog.color.copy(_sky);
      _skyTop.copy(SKY_TOP_NIGHT).lerp(SKY_TOP_DAY, d).lerp(SKY_TOP_DUSK, 4 * d * (1 - d) * 0.5);
      skyUniforms.bottomColor.value.copy(_sky);
      skyUniforms.topColor.value.copy(_skyTop);
      sky.position.set(player.position.x, 0, player.position.z);
      sunLight.intensity = mix(0.12, 0.95, d);
      hemiLight.intensity = mix(0.22, 0.75, d);
      streetLight.intensity = mix(2.4, 0.6, d);
      lampBulbMat.emissiveIntensity = mix(1.6, 0.4, d);
      const inside = mix(1.25, 0.75, d);
      for (let i = 0; i < interiorLights.length; i++) interiorLights[i].intensity = inside;

      // The sun arcs over the street and its shadows follow you
      const arc = Math.max(0, Math.min(1, (dayHour - 6) / 12)) * Math.PI;
      const sx = d > 0 ? Math.cos(arc) * 0.75 : -0.4;
      const sy = d > 0 ? Math.max(0.35, Math.sin(arc)) : 0.8;
      sunLight.position.set(player.position.x + sx * 70, sy * 70, player.position.z + 32);
      sunLight.target.position.set(player.position.x, 0, player.position.z);

      const hh = Math.floor(dayHour);
      const mm = Math.floor((dayHour - hh) * 6) * 10;
      const text = WEEK[weekdayIndex()] + " · Day " + dayCount + " · " + String(hh).padStart(2, "0") + ":" + String(mm).padStart(2, "0");
      if (text !== lastClockText) {
        lastClockText = text;
        clockEl.textContent = text;
        timeBtn.textContent = isBedtime() ? "Skip to Morning" : "Skip to Night";
      }
    }

    timeBtn.addEventListener("click", () => {
      if (isBedtime()) advanceTime(((7 - dayHour) + 24) % 24);
      else advanceTime(20.5 - dayHour);
      timeBtn.blur();
    });

    document.getElementById("resetBtn").addEventListener("click", () => {
      driving = false;
      sitting = null;
      closeShop();
      cancelPlacing();
      if (wardrobeOpen) toggleWardrobe(false);
      resetCar();
      dogRiding = false;
      dogWasDriving = false;
      dog.position.set(2.4, 0, 10.2);
      player.position.set(0, 0, 10.5);
      velocity.set(0, 0, 0);
      camYaw = 0;
    });

    const controlsPanel = document.getElementById("controlsPanel");
    document.getElementById("optionsBtn").addEventListener("click", () => setPaused(true));
    document.getElementById("pauseControlsBtn").addEventListener("click", () => {
      controlsPanel.classList.toggle("hidden");
    });

    // Collision Helper (Circle vs AABB in XZ)
    function resolveCollisions(pos, radius) {
      for (let i = 0; i < colliders.length; i++) {
        const c = colliders[i];
        if (!c.active) continue;
        if (pos.y + 3.0 < c.minY || pos.y > c.maxY - 0.15) continue;

        const closestX = Math.max(c.minX, Math.min(pos.x, c.maxX));
        const closestZ = Math.max(c.minZ, Math.min(pos.z, c.maxZ));
        const dx = pos.x - closestX;
        const dz = pos.z - closestZ;
        const distSq = dx * dx + dz * dz;

        if (distSq < radius * radius) {
          const dist = Math.sqrt(distSq);
          if (dist > 0.0001) {
            const push = radius - dist;
            pos.x += (dx / dist) * push;
            pos.z += (dz / dist) * push;
          } else {
            pos.z += radius;
          }
        }
      }
    }

    function groundHeight(x, z) {
      if (x > -18.2 && x < 10.2 && z > -22.2 && z < 7.8 && !(x < -10.2 && z > 6.2)) return 0.2;
      for (let i = 0; i < raisedAreas.length; i++) {
        const a = raisedAreas[i];
        if (x > a.minX && x < a.maxX && z > a.minZ && z < a.maxZ) return a.h || 0.2;
      }
      return 0;
    }

    function updateRoomLabel(p) {
      let label = "Neighbourhood";
      if (p.x > -18 && p.x < -10 && p.z > -10 && p.z < 6) label = "Music Room";
      else if (p.x > -10 && p.x < 10 && p.z > -10 && p.z < 6) {
        if (p.z < -1) label = p.x < -2 ? "Margot's Bedroom" : p.x < 3 ? "Bathroom" : "Second Bedroom";
        else label = p.x < 0 ? "Open Kitchen" : "Living Area";
      } else if (p.x > CAFE_X - 10 && p.x < CAFE_X + 10 && p.z > -8 && p.z < 6) label = "Coco's Café";
      else if (p.x > CAFE_X - 10 && p.x < CAFE_X + 10 && p.z >= 6 && p.z < 11) label = "Café Terrace";
      else if (p.x > -12 && p.x < 12 && p.z > 27 && p.z < 46) label = "Stella's Garden";
      else if (p.x > SQ_X - 10 && p.x < SQ_X + 10 && p.z > -8 && p.z < 6) label = "Squish Squish";
      else if (p.x > 30 && p.x < 50 && p.z >= 6 && p.z < 11) label = "Olivia's Garden";
      if (p.x > -18 && p.x < 10 && p.z > -22 && p.z <= -10) {
        label = p.z > -14 ? "Great Room" : p.x < -8 ? "Mabel's Room" : p.x < 1 ? "Dad's Room" : "Holly's Room";
      }
      {
        for (let i = 0; i < buildings.length; i++) {
          const b = buildings[i];
          if (!b.quiet && p.x > b.minX && p.x < b.maxX && p.z > b.minZ && p.z < b.maxZ) label = b.name;
        }
      }
      roomTagEl.textContent = label;
    }

    // ------------------------------------------------------------------
    // Drivable pink convertible sports car
    // ------------------------------------------------------------------
    const CAR_SCALE = 1.7;
    const CAR_SPAWN = { x: -10, z: 16.6, heading: Math.PI / 2 };
    const car = new THREE.Group();
    car.scale.setScalar(CAR_SCALE);
    scene.add(car);

    const carPaint = new THREE.MeshStandardMaterial({ color: 0xff4f9a, metalness: 0.35, roughness: 0.28 });
    const carPaintDark = new THREE.MeshStandardMaterial({ color: 0xd63a80, metalness: 0.3, roughness: 0.35 });
    const carCream = new THREE.MeshStandardMaterial({ color: 0xfff3f7, roughness: 0.6 });
    const carBlack = new THREE.MeshStandardMaterial({ color: 0x17171b, roughness: 0.6 });
    const carChrome = new THREE.MeshStandardMaterial({ color: 0xe8ebf0, metalness: 0.85, roughness: 0.2 });
    const tyreMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1d, roughness: 0.9 });
    const headlampMat = new THREE.MeshStandardMaterial({ color: 0xfffbe6, emissive: 0xfff1b8, emissiveIntensity: 0.4 });
    const tailLampMat = new THREE.MeshStandardMaterial({ color: 0xff2a3c, emissive: 0xff1026, emissiveIntensity: 0.4 });

    function cpart(w, h, d, mat, x, y, z, parent) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      m.receiveShadow = true;
      (parent || car).add(m);
      return m;
    }

    // Body (model faces +z)
    cpart(2.2, 0.5, 5.0, carPaint, 0, 0.55, 0);                       // lower tub
    cpart(2.3, 0.14, 5.1, carPaintDark, 0, 0.34, 0);                  // side skirts
    cpart(2.1, 0.22, 1.9, carPaint, 0, 0.88, 1.5).rotation.x = 0.07;  // sloping bonnet
    cpart(0.7, 0.06, 1.2, carPaintDark, 0, 1.0, 1.45).rotation.x = 0.07; // bonnet scoop
    cpart(2.1, 0.26, 1.15, carPaint, 0, 0.93, -1.9);                  // rear deck
    cpart(0.18, 0.26, 2.3, carPaint, -1.01, 0.93, -0.2);              // door tops
    cpart(0.18, 0.26, 2.3, carPaint, 1.01, 0.93, -0.2);
    cpart(0.03, 0.03, 0.9, carChrome, -1.11, 0.72, -0.1);             // door handles
    cpart(0.03, 0.03, 0.9, carChrome, 1.11, 0.72, -0.1);
    cpart(2.0, 0.08, 0.5, carPaintDark, 0, 1.22, -2.35);              // spoiler
    cpart(0.1, 0.18, 0.2, carPaintDark, -0.8, 1.12, -2.3);
    cpart(0.1, 0.18, 0.2, carPaintDark, 0.8, 1.12, -2.3);
    // Front end
    cpart(2.24, 0.2, 0.2, carBlack, 0, 0.42, 2.5);                    // splitter
    cpart(1.1, 0.16, 0.06, carBlack, 0, 0.62, 2.52);                  // grille
    cpart(0.5, 0.14, 0.08, headlampMat, -0.78, 0.74, 2.5, car).castShadow = false;
    cpart(0.5, 0.14, 0.08, headlampMat, 0.78, 0.74, 2.5, car).castShadow = false;
    // Rear end
    cpart(2.24, 0.2, 0.2, carBlack, 0, 0.42, -2.5);
    cpart(0.6, 0.12, 0.08, tailLampMat, -0.72, 0.74, -2.5).castShadow = false;
    cpart(0.6, 0.12, 0.08, tailLampMat, 0.72, 0.74, -2.5).castShadow = false;
    cpart(0.55, 0.18, 0.04, carCream, 0, 0.62, -2.52);                // number plate
    cpart(0.14, 0.1, 0.2, carChrome, -0.55, 0.36, -2.55);             // exhausts
    cpart(0.14, 0.1, 0.2, carChrome, 0.55, 0.36, -2.55);
    // Windscreen and mirrors
    const screen = cpart(1.95, 0.62, 0.05, glassMat, 0, 1.28, 0.72);
    screen.rotation.x = -0.5;
    screen.castShadow = false;
    cpart(2.05, 0.06, 0.08, carChrome, 0, 1.56, 0.57);
    cpart(0.06, 0.66, 0.08, carChrome, -1.0, 1.28, 0.72).rotation.x = -0.5;
    cpart(0.06, 0.66, 0.08, carChrome, 1.0, 1.28, 0.72).rotation.x = -0.5;
    cpart(0.22, 0.14, 0.1, carPaint, -1.2, 1.1, 0.62);
    cpart(0.22, 0.14, 0.1, carPaint, 1.2, 1.1, 0.62);
    // Cabin: cream interior, two seats, dashboard, steering wheel (right-hand drive)
    cpart(1.84, 0.03, 2.3, carBlack, 0, 0.815, -0.2).castShadow = false;
    cpart(1.84, 0.3, 0.3, carCream, 0, 1.0, 0.72);
    cpart(0.3, 0.2, 1.6, carCream, 0, 0.9, -0.3);                     // centre console
    [-0.5, 0.5].forEach((sx) => {
      cpart(0.72, 0.18, 0.78, carCream, sx, 0.91, -0.6);
      cpart(0.72, 0.8, 0.16, carCream, sx, 1.28, -1.05).rotation.x = -0.12;
      cpart(0.4, 0.2, 0.14, carPaintDark, sx, 1.76, -1.1);
      cpart(0.3, 0.6, 0.03, carPaint, sx, 1.3, -0.96).rotation.x = -0.12; // pink seat stripe
    });
    const wheelRim = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.035, 8, 20), carBlack);
    wheelRim.position.set(-0.5, 1.22, 0.42);
    wheelRim.rotation.x = -0.35;
    car.add(wheelRim);
    cpart(0.06, 0.06, 0.3, carBlack, -0.5, 1.18, 0.56);

    // Wheels
    const carWheels = [];
    const frontWheelPivots = [];
    const tyreGeo = new THREE.CylinderGeometry(0.45, 0.45, 0.36, 22);
    tyreGeo.rotateZ(Math.PI / 2);
    const hubGeo = new THREE.CylinderGeometry(0.27, 0.27, 0.38, 5);
    hubGeo.rotateZ(Math.PI / 2);
    [[-1.12, 1.55], [1.12, 1.55], [-1.12, -1.55], [1.12, -1.55]].forEach(([wx, wz]) => {
      const pivot = new THREE.Group();
      pivot.position.set(wx, 0.45, wz);
      const tyre = new THREE.Mesh(tyreGeo, tyreMat);
      tyre.castShadow = true;
      tyre.add(new THREE.Mesh(hubGeo, carChrome));
      pivot.add(tyre);
      car.add(pivot);
      carWheels.push(tyre);
      if (wz > 0) frontWheelPivots.push(pivot);
    });

    // Driving state
    let driving = false;
    let carSpeed = 0;
    let carSteer = 0;
    let carHeading = CAR_SPAWN.heading;
    const carCollider = { minX: 0, maxX: 0, minY: 0, maxY: 1.9, minZ: 0, maxZ: 0, active: true };
    colliders.push(carCollider);
    const speedoEl = document.getElementById("speedo");
    const speedValEl = document.getElementById("speedVal");
    // Sat-nav: a simple arrow, shown only while driving, that always points
    // toward home (relative to which way the car's currently facing).
    const satnavEl = document.getElementById("satnav");
    const satnavArrowEl = document.getElementById("satnavArrow");
    const satnavLabelEl = document.getElementById("satnavLabel");
    const HOME_NAV = { x: 0, z: 10.5 };
    function updateSatnav() {
      const show = driving;
      satnavEl.style.display = show ? "flex" : "none";
      satnavLabelEl.style.display = show ? "block" : "none";
      if (!show) return;
      const dx = HOME_NAV.x - car.position.x;
      const dz = HOME_NAV.z - car.position.z;
      const bearing = Math.atan2(dx, dz);
      const rel = bearing - carHeading;
      satnavArrowEl.style.transform = "rotate(" + rel + "rad)";
    }
    // GTA-style wanted stars: fill one per speeding strike (5 strikes = jailed)
    const wantedStarsEl = document.getElementById("wantedStars");
    function renderWantedStars() {
      const n = Math.max(0, Math.min(5, social.speedStrikes || 0));
      wantedStarsEl.innerHTML = "";
      for (let i = 0; i < 5; i++) {
        const s = document.createElement("span");
        s.className = "wstar" + (i < n ? " on" : "");
        s.textContent = "★";
        wantedStarsEl.appendChild(s);
      }
    }

    function resetCar() {
      car.position.set(CAR_SPAWN.x, 0, CAR_SPAWN.z);
      carHeading = CAR_SPAWN.heading;
      carSpeed = 0;
      carSteer = 0;
    }
    resetCar();

    // Convert an offset in the car's own frame to world x/z
    function carOffset(lx, lz) {
      const s = Math.sin(carHeading), c = Math.cos(carHeading);
      return { x: car.position.x + lx * c + lz * s, z: car.position.z - lx * s + lz * c };
    }

    function nearCar() {
      const dx = player.position.x - car.position.x;
      const dz = player.position.z - car.position.z;
      return !driving && dx * dx + dz * dz < 6.5 * 6.5;
    }

    function enterCar() {
      driving = true;
      if (shiftLock) {
        shiftLock = false;
        crosshairEl.style.display = "none";
        if (document.pointerLockElement) document.exitPointerLock();
      }
      if (camDist < 9 && camDist >= 1.1) camDist = 12;
    }

    function exitCar() {
      if (!driving) return;
      driving = false;
      carSpeed *= 0.3;
      const out = carOffset(-3.3, -0.6);
      player.position.set(out.x, 0, out.z);
      velocity.set(0, 0, 0);
    }

    const _carProbe = new THREE.Vector3();
    function updateCar(dt) {
      let throttle = 0;
      let steer = 0;
      if (driving) {
        if (keys["KeyW"] || keys["ArrowUp"]) throttle += 1;
        if (keys["KeyS"] || keys["ArrowDown"]) throttle -= 1;
        if (keys["KeyD"] || keys["ArrowRight"]) steer += 1;
        if (keys["KeyA"] || keys["ArrowLeft"]) steer -= 1;
        throttle = Math.max(-1, Math.min(1, throttle + pad.throttle));
        steer = Math.max(-1, Math.min(1, steer + pad.moveX));
      }

      if (throttle > 0) carSpeed += (carSpeed < 0 ? 42 : 17) * throttle * dt;
      else if (throttle < 0) carSpeed += (carSpeed > 0 ? 42 : 12) * throttle * dt;
      else carSpeed -= Math.sign(carSpeed) * Math.min(Math.abs(carSpeed), 8 * dt);
      carSpeed = Math.max(-12, Math.min(46, carSpeed));

      carSteer += (steer - carSteer) * Math.min(1, dt * 8);
      const grip = Math.max(-1, Math.min(1, carSpeed / 9));
      carHeading -= carSteer * 1.7 * grip * dt;

      const fx = Math.sin(carHeading), fz = Math.cos(carHeading);
      car.position.x += fx * carSpeed * dt;
      car.position.z += fz * carSpeed * dt;

      // Bump into walls, furniture and the streetlamp (front and rear probes)
      const wasActive = carCollider.active;
      carCollider.active = false;
      let bumped = false;
      for (let sgn = -1; sgn <= 1; sgn += 2) {
        _carProbe.set(car.position.x + fx * 2.6 * sgn, 0, car.position.z + fz * 2.6 * sgn);
        const bx = _carProbe.x, bz = _carProbe.z;
        resolveCollisions(_carProbe, 1.9);
        if (_carProbe.x !== bx || _carProbe.z !== bz) {
          car.position.x += _carProbe.x - bx;
          car.position.z += _carProbe.z - bz;
          bumped = true;
        }
      }
      carCollider.active = wasActive;
      if (bumped) carSpeed *= Math.max(0, 1 - dt * 6);

      // Stay on the baseplate
      const lim = 116;
      if (car.position.x < BOUNDS.minX + 4 || car.position.x > BOUNDS.maxX - 4 ||
          car.position.z < BOUNDS.minZ + 4 || car.position.z > BOUNDS.maxZ - 4) {
        car.position.x = Math.max(BOUNDS.minX + 4, Math.min(BOUNDS.maxX - 4, car.position.x));
        car.position.z = Math.max(BOUNDS.minZ + 4, Math.min(BOUNDS.maxZ - 4, car.position.z));
        carSpeed *= Math.max(0, 1 - dt * 6);
      }

      car.rotation.y = carHeading;
      const spin = (carSpeed * dt) / (0.45 * CAR_SCALE);
      carWheels.forEach((w) => (w.rotation.x += spin));
      frontWheelPivots.forEach((pv) => (pv.rotation.y = -carSteer * 0.45));
      headlampMat.emissiveIntensity = isNight ? 2.2 : 0.4;
      tailLampMat.emissiveIntensity = (driving && throttle < 0) ? 2.4 : (isNight ? 1.0 : 0.4);

      // Parked car is solid for the player on foot
      const ex = Math.abs(Math.cos(carHeading)) * 1.95 + Math.abs(fx) * 4.4;
      const ez = Math.abs(fx) * 1.95 + Math.abs(Math.cos(carHeading)) * 4.4;
      carCollider.minX = car.position.x - ex;
      carCollider.maxX = car.position.x + ex;
      carCollider.minZ = car.position.z - ez;
      carCollider.maxZ = car.position.z + ez;
      carCollider.active = !driving;

      // Seat the driver
      if (driving) {
        const seat = carOffset(-0.5 * CAR_SCALE, -0.62 * CAR_SCALE);
        player.position.set(seat.x, 0.78, seat.z);
        player.rotation.y = carHeading;
        velocity.y = 0;
        onGround = true;
      }
    }

    // ------------------------------------------------------------------
    // Winnie the Jack Russell
    // ------------------------------------------------------------------
    const dog = new THREE.Group();
    dog.scale.setScalar(1.15);
    dog.position.set(2.4, 0, 10.2);
    scene.add(dog);

    const dogWhite = new THREE.MeshStandardMaterial({ color: 0xfbf8f2, roughness: 0.8 });
    const dogTan = new THREE.MeshStandardMaterial({ color: 0xa9683c, roughness: 0.8 });
    const dogBlack = new THREE.MeshStandardMaterial({ color: 0x141212, roughness: 0.4 });
    const collarMat = new THREE.MeshStandardMaterial({ color: 0xff5fa2, roughness: 0.5 });
    const tagMat = new THREE.MeshStandardMaterial({ color: 0xf7d060, metalness: 0.7, roughness: 0.3 });

    function dpart(geo, mat, x, y, z, sx, sy, sz, parent) {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.scale.set(sx || 1, sy || 1, sz || 1);
      m.castShadow = true;
      (parent || dog).add(m);
      return m;
    }
    const ballGeo = new THREE.SphereGeometry(1, 20, 14);

    dpart(ballGeo, dogWhite, 0, 0.56, 0, 0.3, 0.29, 0.56);              // body
    dpart(ballGeo, dogWhite, 0, 0.6, 0.3, 0.29, 0.3, 0.3);              // chest
    dpart(ballGeo, dogTan, 0.06, 0.71, -0.2, 0.24, 0.16, 0.3);          // saddle patch
    dpart(ballGeo, dogTan, -0.2, 0.58, 0.02, 0.12, 0.16, 0.16);         // side spot
    dpart(ballGeo, dogWhite, 0, 0.8, 0.46, 0.17, 0.2, 0.17);            // neck
    const dogHead = new THREE.Group();
    dogHead.position.set(0, 0.98, 0.6);
    dog.add(dogHead);
    dpart(ballGeo, dogWhite, 0, 0, 0, 0.26, 0.25, 0.26, dogHead);       // head
    [-1, 1].forEach((s) => {
      dpart(ballGeo, dogTan, s * 0.14, 0.05, 0.02, 0.16, 0.19, 0.2, dogHead);   // eye patches
      dpart(ballGeo, dogBlack, s * 0.11, 0.06, 0.225, 0.04, 0.045, 0.03, dogHead); // eyes
      const ear = dpart(ballGeo, dogTan, s * 0.2, 0.2, 0.04, 0.12, 0.15, 0.05, dogHead); // folded ears
      ear.rotation.set(0.7, 0, s * -0.35);
    });
    dpart(ballGeo, dogWhite, 0, -0.08, 0.24, 0.13, 0.11, 0.17, dogHead); // muzzle
    dpart(ballGeo, dogBlack, 0, -0.04, 0.41, 0.055, 0.045, 0.04, dogHead); // nose
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.04, 8, 20), collarMat);
    collar.position.set(0, 0.82, 0.45);
    collar.rotation.x = Math.PI / 2 - 0.6;
    dog.add(collar);
    dpart(ballGeo, tagMat, 0, 0.7, 0.6, 0.05, 0.05, 0.02);

    const dogLegs = [];
    [[-0.17, 0.36], [0.17, 0.36], [-0.17, -0.36], [0.17, -0.36]].forEach(([lx, lz]) => {
      const pivot = new THREE.Group();
      pivot.position.set(lx, 0.44, lz);
      dpart(new THREE.CylinderGeometry(0.075, 0.065, 0.4, 10), dogWhite, 0, -0.2, 0, 1, 1, 1, pivot);
      dpart(ballGeo, dogWhite, 0, -0.4, 0.03, 0.08, 0.05, 0.11, pivot);
      dog.add(pivot);
      dogLegs.push(pivot);
    });
    const dogTail = new THREE.Group();
    dogTail.position.set(0, 0.74, -0.5);
    dogTail.rotation.x = -0.5;
    dog.add(dogTail);
    dpart(new THREE.CylinderGeometry(0.035, 0.055, 0.4, 8), dogWhite, 0, 0.2, 0, 1, 1, 1, dogTail);
    dpart(ballGeo, dogTan, 0, 0.4, 0, 0.045, 0.06, 0.045, dogTail);

    // Name tag
    (function () {
      const c = document.createElement("canvas");
      c.width = 256;
      c.height = 72;
      const ctx = c.getContext("2d");
      ctx.fillStyle = "rgba(24,24,30,0.78)";
      const r = 30;
      ctx.beginPath();
      ctx.moveTo(r, 6); ctx.lineTo(256 - r, 6); ctx.arc(256 - r, 36, r, -Math.PI / 2, Math.PI / 2);
      ctx.lineTo(r, 66); ctx.arc(r, 36, r, Math.PI / 2, -Math.PI / 2);
      ctx.fill();
      ctx.fillStyle = "#ffd1e3";
      ctx.font = "bold 38px Segoe UI, Arial, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("Winnie", 128, 38);
      const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthWrite: false }));
      tag.scale.set(1.3, 0.37, 1);
      tag.position.y = 1.72;
      dog.add(tag);
    })();

    // Dog bed in the living area
    (function () {
      const bedPink = new THREE.MeshStandardMaterial({ color: 0xf48fb8, roughness: 0.85 });
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.72, 0.2, 10, 28), bedPink);
      rim.rotation.x = Math.PI / 2;
      rim.position.set(8.5, 0.4, 5.0);
      rim.castShadow = true;
      scene.add(rim);
      const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.72, 0.16, 24),
        new THREE.MeshStandardMaterial({ color: 0xfff3f7, roughness: 0.9 }));
      pad.position.set(8.5, 0.3, 5.0);
      scene.add(pad);
    })();

    // Hearts
    const heartTex = (function () {
      const c = document.createElement("canvas");
      c.width = 128;
      c.height = 128;
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#ff4f8b";
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(64, 112);
      ctx.bezierCurveTo(8, 70, 10, 20, 40, 20);
      ctx.bezierCurveTo(54, 20, 64, 32, 64, 42);
      ctx.bezierCurveTo(64, 32, 74, 20, 88, 20);
      ctx.bezierCurveTo(118, 20, 120, 70, 64, 112);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "rgba(255,255,255,0.55)";
      ctx.beginPath();
      ctx.ellipse(42, 42, 9, 6, -0.6, 0, Math.PI * 2);
      ctx.fill();
      return new THREE.CanvasTexture(c);
    })();
    const hearts = [];
    function spawnHeart(x, y, z) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: heartTex, transparent: true, depthWrite: false }));
      s.position.set(x, y, z);
      scene.add(s);
      hearts.push({ sprite: s, age: 0, drift: (Math.random() - 0.5) * 0.6 });
    }

    // Behaviour
    let dogRiding = false;
    let dogFollowing = false;
    let dogHappy = 0;
    let dogVy = 0;
    let dogPhase = 0;
    let dogStuck = 0;
    let dogWasDriving = false;
    let dogTime = 0;

    function dogDistance() {
      const dx = player.position.x - dog.position.x;
      const dz = player.position.z - dog.position.z;
      return Math.sqrt(dx * dx + dz * dz);
    }

    function petDog() {
      if (dogDistance() > 5) return false;
      dogHappy = 2.2;
      spawnHeart(dog.position.x, dog.position.y + 2.0, dog.position.z);
      if (!dogRiding && dogVy === 0) dogVy = 5.5;
      return true;
    }

    function dogGroundY() {
      const q = dog.position;
      return groundHeight(q.x, q.z);
    }

    function updateDog(dt) {
      dogTime += dt;
      dogHappy = Math.max(0, dogHappy - dt);
      if (margotJailed()) {
        dogRiding = false;
        dogWasDriving = driving;
        dog.position.set(JAIL.window.x + 1.2, 0, 7.5);
        dog.rotation.y = Math.PI;
        return;
      }
      if (scooting && scooterDog) {
        // Winnie rides in the front basket
        const yaw = player.rotation.y;
        dog.position.set(player.position.x + Math.sin(yaw) * 1.35, player.position.y + 1.5, player.position.z + Math.cos(yaw) * 1.35);
        dog.rotation.y = yaw;
        dogVy = 0;
        dogWasDriving = driving;
        return;
      }

      // Hop in and out of the car with you
      if (driving && !dogWasDriving) dogRiding = dogDistance() < 16;
      if (!driving && dogWasDriving && dogRiding) {
        dogRiding = false;
        const out = carOffset(3.3, -0.6);
        dog.position.set(out.x, 0, out.z);
      }
      dogWasDriving = driving;

      let moving = false;
      if (dogRiding) {
        const seat = carOffset(0.5 * CAR_SCALE, -0.55 * CAR_SCALE);
        dog.position.set(seat.x, 1.0 * CAR_SCALE, seat.z);
        dog.rotation.y = carHeading;
        dogVy = 0;
      } else {
        const dx = player.position.x - dog.position.x;
        const dz = player.position.z - dog.position.z;
        const dist = Math.sqrt(dx * dx + dz * dz);
        if (driving) dogFollowing = false;
        else if (dist > 3.6) dogFollowing = true;
        else if (dist < 2.5) dogFollowing = false;

        if (dist > 60) {
          dog.position.set(player.position.x + 1.6, 0, player.position.z + 1.2);
        } else if (dogFollowing) {
          const speed = dist > 9 ? 13.5 : 8.5;
          const bx = dog.position.x, bz = dog.position.z;
          dog.position.x += (dx / dist) * speed * dt;
          dog.position.z += (dz / dist) * speed * dt;
          resolveCollisions(dog.position, 0.45);
          const mx = dog.position.x - bx, mz = dog.position.z - bz;
          const moved = Math.sqrt(mx * mx + mz * mz);
          moving = moved > speed * dt * 0.15;
          // If a wall is in the way for a while, catch up with you
          dogStuck = moved < speed * dt * 0.4 ? dogStuck + dt : 0;
          if (dogStuck > 1.6 && dist > 5) {
            dog.position.set(player.position.x + 1.4, 0, player.position.z + 1.0);
            resolveCollisions(dog.position, 0.45);
            dogStuck = 0;
          }
          if (moved > 0.0005) {
            let diff = Math.atan2(mx, mz) - dog.rotation.y;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            dog.rotation.y += diff * Math.min(1, dt * 12);
          }
        } else if (dist > 0.01) {
          // Look at you while waiting
          let diff = Math.atan2(dx, dz) - dog.rotation.y;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          dog.rotation.y += diff * Math.min(1, dt * 5);
        }

        // Happy hop and gravity
        const gy = dogGroundY();
        dogVy -= 26 * dt;
        dog.position.y += dogVy * dt;
        if (dog.position.y <= gy) {
          dog.position.y = gy;
          dogVy = dogHappy > 0.9 ? 5.5 : 0;
        }
      }

      // Legs, tail and head
      if (moving) {
        dogPhase += dt * 18;
        const sw = Math.sin(dogPhase) * 0.8;
        dogLegs[0].rotation.x = sw;
        dogLegs[1].rotation.x = -sw;
        dogLegs[2].rotation.x = -sw;
        dogLegs[3].rotation.x = sw;
      } else {
        dogLegs.forEach((l) => (l.rotation.x *= 0.8));
      }
      const wagSpeed = dogHappy > 0 ? 26 : 9;
      const wagAmp = dogHappy > 0 ? 0.9 : 0.35;
      dogTail.rotation.z = Math.sin(dogTime * wagSpeed) * wagAmp;
      dogHead.rotation.z = dogHappy > 0 ? Math.sin(dogTime * 9) * 0.22 : dogHead.rotation.z * 0.85;
      dogHead.rotation.x = dogHappy > 0 ? -0.25 : dogHead.rotation.x * 0.85;

      // Floating hearts
      for (let i = hearts.length - 1; i >= 0; i--) {
        const h = hearts[i];
        h.age += dt;
        const k = h.age / 1.5;
        h.sprite.position.y += 1.5 * dt;
        h.sprite.position.x += h.drift * dt;
        const pop = Math.min(1, h.age * 7);
        h.sprite.scale.setScalar(0.9 * pop * (1 + 0.12 * Math.sin(h.age * 12)));
        h.sprite.material.opacity = Math.max(0, 1 - k * k);
        if (k >= 1) {
          scene.remove(h.sprite);
          h.sprite.material.dispose();
          hearts.splice(i, 1);
        }
      }
    }

    // ------------------------------------------------------------------
    // Neighbourhood: Stella's house, Coco's Café, trees, signs
    // ------------------------------------------------------------------
    const CAFE_X = 155;

    function makeTextTexture(lines, w, h, bg, fg, size) {
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      const ctx = c.getContext("2d");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = fg;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = "bold " + size + "px Segoe UI, Arial, sans-serif";
      const step = h / (lines.length + 1);
      lines.forEach((ln, i) => ctx.fillText(ln, w / 2, step * (i + 1)));
      return new THREE.CanvasTexture(c);
    }

    function makeSignBoard(lines, w, h, bg, fg, size, x, y, z, faceBack) {
      const plain = new THREE.MeshStandardMaterial({ color: bg, roughness: 0.6 });
      const face = new THREE.MeshStandardMaterial({ map: makeTextTexture(lines, 512, Math.round(512 * h / w), bg, fg, size), roughness: 0.6 });
      const mats = [plain, plain, plain, plain, faceBack ? plain : face, faceBack ? face : plain];
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.12), mats);
      m.position.set(x, y, z);
      m.castShadow = true;
      scene.add(m);
      return m;
    }

    function makeNameTag(text, colour) {
      const c = document.createElement("canvas");
      c.width = 256;
      c.height = 72;
      const ctx = c.getContext("2d");
      ctx.fillStyle = "rgba(24,24,30,0.78)";
      const r = 30;
      ctx.beginPath();
      ctx.moveTo(r, 6); ctx.lineTo(256 - r, 6); ctx.arc(256 - r, 36, r, -Math.PI / 2, Math.PI / 2);
      ctx.lineTo(r, 66); ctx.arc(r, 36, r, Math.PI / 2, -Math.PI / 2);
      ctx.fill();
      ctx.fillStyle = colour;
      ctx.font = "bold 38px Segoe UI, Arial, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(text, 128, 38);
      const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthWrite: false }));
      tag.scale.set(1.9, 0.53, 1);
      return tag;
    }

    function addTree(x, z) {
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.45, 3.2, 10),
        new THREE.MeshStandardMaterial({ color: 0x7a5236, roughness: 0.9 }));
      trunk.position.set(x, 1.6, z);
      trunk.castShadow = true;
      scene.add(trunk);
      const leafMat = new THREE.MeshStandardMaterial({ color: 0x4f9f46, roughness: 0.9 });
      [[0, 4.6, 0, 2.2], [1.2, 4.0, 0.4, 1.5], [-1.1, 4.1, -0.5, 1.6], [0.2, 5.8, 0.2, 1.4]].forEach(([ox, oy, oz, r]) => {
        const leaf = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10), leafMat);
        leaf.position.set(x + ox, oy, z + oz);
        leaf.castShadow = true;
        scene.add(leaf);
      });
      colliders.push({ minX: x - 0.45, maxX: x + 0.45, minY: 0, maxY: 3.2, minZ: z - 0.45, maxZ: z + 0.45, active: true });
    }
    // Signpost outside Margot's house pointing to the café
    addBox(0.2, 3.2, 0.2, 15, 1.6, 11.6, lampMetalMat, { solid: true });
    makeSignBoard(["Coco's Café  →"], 3.6, 0.9, "#ff8fc0", "#ffffff", 64, 15, 3.1, 11.75, false);

    // ---- Stella's house, over the road ----
    const lilacWall = new THREE.MeshStandardMaterial({ color: 0xc7b0ee, roughness: 0.7 });
    const purpleRoof = new THREE.MeshStandardMaterial({ color: 0x7a4fc4, roughness: 0.6 });
    const deepPurple = new THREE.MeshStandardMaterial({ color: 0x5b2f9e, roughness: 0.5 });
    const paneMat = new THREE.MeshStandardMaterial({ color: 0xcfeaff, roughness: 0.2, emissive: 0xfff2c4, emissiveIntensity: 0 });
    // ---- Coco's Café ----
    const cafeWall = new THREE.MeshStandardMaterial({ color: 0xfff1dc, roughness: 0.75 });
    const cafeTrim = new THREE.MeshStandardMaterial({ color: 0x8a5a3c, roughness: 0.6 });
    const cafeMint = new THREE.MeshStandardMaterial({ color: 0x9fe0c6, roughness: 0.6 });
    const cafeFloorTex = makeTileTexture("#f3dcc0", "#fff6e8");
    cafeFloorTex.repeat.set(10, 7);
    (function () {
      const X = CAFE_X;
      const S = { solid: true, camBlock: true };
      addBox(20.4, 0.2, 14.4, X, 0.1, -1, new THREE.MeshStandardMaterial({ map: cafeFloorTex, roughness: 0.6 }), { castShadow: false });
      addBox(20.4, wallH, t, X, wallY, -8, cafeWall, S);
      addBox(t, wallH, 14, X - 10, wallY, -1, cafeWall, S);
      addBox(t, wallH, 14, X + 10, wallY, -1, cafeWall, S);
      [-1, 1].forEach((s) => {
        addBox(2.2, wallH, t, X + s * 8.9, wallY, 6, cafeWall, S);
        addBox(3.6, 1.5, t, X + s * 6.0, 0.95, 6, cafeWall, S);
        addBox(3.6, 1.5, t, X + s * 6.0, 4.85, 6, cafeWall, S);
        addBox(3.6, 2.4, 0.08, X + s * 6.0, 2.9, 6, glassMat, { castShadow: false });
        addBox(2.7, wallH, t, X + s * 2.85, wallY, 6, cafeWall, S);
        addBox(0.5, wallH, 0.5, X + s * 10.05, wallY, 6.05, cafeTrim);
        addBox(0.5, wallH, 0.5, X + s * 10.05, wallY, -8.05, cafeTrim);
      });
      addBox(3.2, 1.4, t, X, 4.9, 6, cafeWall, S);
      addBox(21.2, 0.3, 15.2, X, 5.75, -1, trimWhite, { camBlock: true });
      addBox(21.4, 0.9, 15.4, X, 6.35, -1, cafeTrim);
      // Striped awning and sign
      const awnTex = makeTileTexture("#ff8fc0", "#ffffff");
      awnTex.repeat.set(10, 0.5);
      const awning = addBox(20.6, 0.14, 2.6, X, 4.75, 7.2, new THREE.MeshStandardMaterial({ map: awnTex, roughness: 0.7 }));
      awning.rotation.x = 0.28;
      makeSignBoard(["Coco's Café"], 8, 1.5, "#8a5a3c", "#fff1dc", 92, X, 6.55, 6.85, false);
      addBox(3.2, 0.12, 5, X, 0.06, 8.5, pavementMat, { castShadow: false });
      // Counter, till, coffee machine, cookie stand, menu
      addBox(8, 1.35, 1.2, X, 0.88, -4.5, cafeMint, { solid: true });
      addBox(8.2, 0.12, 1.4, X, 1.6, -4.5, counterMat);
      addBox(0.7, 0.5, 0.6, X + 3.1, 1.9, -4.5, darkScreen);
      addBox(1.2, 1.1, 0.9, X - 3.0, 2.2, -4.6, metalMat);
      addBox(1.3, 0.06, 0.9, X, 1.7, -4.4, trimWhite);
      for (let i = 0; i < 5; i++) {
        const ck = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.07, 14),
          new THREE.MeshStandardMaterial({ color: 0xc98a4b, roughness: 0.9 }));
        ck.position.set(X - 0.44 + i * 0.22, 1.76 + (i % 2) * 0.05, -4.4 + (i % 2) * 0.12);
        scene.add(ck);
      }
      makeSignBoard(["MENU", "Mocha  5", "Hot Chocolate  4", "Cookie  3"], 4.6, 2.6, "#2b2b33", "#ffffff", 58, X, 3.7, -7.72, false);
      addBox(1.5, 1.1, 1.2, X - 3.4, 0.55, 7.0, bushMat, { solid: true });
      addBox(1.5, 1.1, 1.2, X + 3.4, 0.55, 7.0, bushMat, { solid: true });
      const cafeLight = new THREE.PointLight(0xfff0dc, 0.75, 26, 1.4);
      cafeLight.position.set(X, 5.0, -1);
      addBox(1.4, 0.14, 1.4, X, 5.55, -1, lampBulbMat, { castShadow: false });
      // A framed picture clear of the menu board, and fairy lights strung
      // along the front, inside, above the door.
      addFramedPicture(X + 7, 3.4, -7.9, 0x8a5a3c);
      addFairyLights(X, 4.6, 5.7, 16.4, "x", 0xffd98a);
    })();

    // Tables and chairs you can sit on
    const seats = [];
    // Phase 6 interactive-object registries: a room light switch toggles
    // the point light it's wired to; a bounce spot gives the player a big
    // jump when pressed (a "bouncy bed"); a cycling TV's screen material
    // has its hue advanced every frame in updateExtras(); a swing door
    // eases open as the player nears its hinge and closes behind them.
    const lightSwitches = [];
    const bounceBeds = [];
    const cyclingTVs = [];
    const swingDoors = [];
    const chairSeatMat = new THREE.MeshStandardMaterial({ color: 0xff8fc0, roughness: 0.6 });
    function addChair(x, floorY, z, heading) {
      const g = new THREE.Group();
      g.position.set(x, floorY, z);
      g.rotation.y = heading;
      const parts = [
        [new THREE.CylinderGeometry(0.5, 0.5, 0.14, 18), chairSeatMat, 0, 0.93, 0],
        [new THREE.CylinderGeometry(0.07, 0.07, 0.86, 8), metalMat, 0, 0.43, 0],
        [new THREE.CylinderGeometry(0.36, 0.4, 0.06, 16), metalMat, 0, 0.03, 0],
        [new THREE.BoxGeometry(0.9, 0.95, 0.1), chairSeatMat, 0, 1.6, -0.48],
        [new THREE.BoxGeometry(0.08, 0.6, 0.08), metalMat, -0.36, 1.1, -0.48],
        [new THREE.BoxGeometry(0.08, 0.6, 0.08), metalMat, 0.36, 1.1, -0.48]
      ];
      parts.forEach(([geo, mat, px, py, pz]) => {
        const m = new THREE.Mesh(geo, mat);
        m.position.set(px, py, pz);
        m.castShadow = true;
        g.add(m);
      });
      scene.add(g);
      seats.push({ x, z, y: floorY + 0.26, heading });
    }
    function addTable(x, floorY, z, parasol) {
      const top = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, 0.1, 24), trimWhite);
      top.position.set(x, floorY + 1.72, z);
      top.castShadow = true;
      scene.add(top);
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 1.7, 10), metalMat);
      leg.position.set(x, floorY + 0.85, z);
      scene.add(leg);
      const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.55, 0.08, 16), metalMat);
      foot.position.set(x, floorY + 0.04, z);
      scene.add(foot);
      colliders.push({ minX: x - 0.3, maxX: x + 0.3, minY: floorY, maxY: floorY + 1.75, minZ: z - 0.3, maxZ: z + 0.3, active: true });
      if (parasol) {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 3.2, 8), metalMat);
        pole.position.set(x, floorY + 3.3, z);
        scene.add(pole);
        const shade = new THREE.Mesh(new THREE.ConeGeometry(2.3, 0.9, 12), chairSeatMat);
        shade.position.set(x, floorY + 4.9, z);
        shade.castShadow = true;
        scene.add(shade);
      }
      addChair(x - 1.7, floorY, z, Math.PI / 2);
      addChair(x + 1.7, floorY, z, -Math.PI / 2);
    }
    addTable(CAFE_X - 5.6, 0.2, 1.2, false);
    addTable(CAFE_X + 5.6, 0.2, 1.2, false);
    addTable(CAFE_X - 6.2, 0, 8.9, true);
    addTable(CAFE_X + 6.2, 0, 8.9, true);

    // ---- Neighbours ----
    const npcs = [];
    function makeNPC(id, name, look, x, y, z, yaw, tagColour) {
      const g = new THREE.Group();
      g.position.set(x, y, z);
      g.rotation.y = yaw;
      scene.add(g);
      if (FACES[id]) Object.assign(look, FACES[id]);
      const doll = buildDoll(g, look);
      const tag = makeNameTag(name, tagColour);
      tag.position.y = 4.05;
      g.add(tag);
      const npc = { id, name, group: g, baseYaw: yaw, line: 0, doll, home: { x, y, z }, following: false, walk: 0, stuck: 0, size: 1 };
      npcs.push(npc);
      return npc;
    }
    const stella = makeNPC("stella", "Stella", {
      top: 0xd9c4f7, skirt: 0x8e5bd6, lips: "#a8475f", tiara: 0xe8ebf0,
      hair: 0x17100e, hairDeep: 0x0b0707, hairFront: 0x2b1c18, hairFront2: 0x1f1512
    }, -66.8, 0, 28.6, Math.PI, "#d9c4f7");
    const coco = makeNPC("coco", "Coco", {
      skin: "#8a5a3c", top: 0x7fd6b5, skirt: 0xfff3e0, lips: "#9c4a55",
      hair: 0x141216, hairDeep: 0x0a090c, hairFront: 0xd6408f, hairFront2: 0xd6408f,
      hairMinY: 2.15, locks: false
    }, CAFE_X, 0.2, -6.4, 0, "#9fe0c6");

    // ---- Squishies ----
    const SQUISHIES = {
      orange: { name: "Orange", icon: "🍊", price: 20, words: ["orange"] },
      strawberry: { name: "Strawberry", icon: "🍓", price: 20, words: ["strawberry"] },
      bun: { name: "Peach Bun", icon: "🍑", price: 25, words: ["peach", "bun"] },
      icecream: { name: "Ice Cream", icon: "🍦", price: 30, words: ["ice cream", "icecream"] },
      doughnut: { name: "Doughnut", icon: "🍩", price: 30, words: ["doughnut", "donut"] },
      cat: { name: "Cat Mochi", icon: "🐱", price: 35, words: ["cat", "mochi"] },
      panda: { name: "Panda Bun", icon: "🐼", price: 40, words: ["panda"] },
      unicorn: { name: "Jumbo Unicorn", icon: "🦄", price: 60, words: ["unicorn"] },
      crown: { name: "Royal Crown", icon: "👑", price: 0, words: ["crown", "royal"] },
      trophy: { name: "Golden Trophy", icon: "🏆", price: 0, words: ["trophy"], keep: true },
      autograph: { name: "Sir Cuddles Autograph", icon: "✍️", price: 0, words: ["autograph"], keep: true, plain: true },
      goldteddy: { name: "Golden Teddy", icon: "🧸", price: 0, words: ["golden teddy", "gold teddy"], keep: true },
      arcadecyan: { name: "Arcade Cyan", icon: "🔷", price: 0, words: ["arcade", "cyan"] },
      arcadepink: { name: "Arcade Pink", icon: "🩷", price: 0, words: ["arcade", "pink squishie"] },
      arcadelime: { name: "Arcade Lime", icon: "🍀", price: 0, words: ["arcade", "lime"] },
      arcadeyellow: { name: "Arcade Yellow", icon: "⭐", price: 0, words: ["arcade", "yellow squishie"] }
    };
    // Maps Penny Falls' own theme index (Cyan/Pink/Lime/Yellow, in that order) to a squishie id
    const ARCADE_SQUISHIE_BY_THEME = ["arcadecyan", "arcadepink", "arcadelime", "arcadeyellow"];
    const SQUISH_SHOP = ["orange", "strawberry", "bun", "icecream", "doughnut", "cat", "panda", "unicorn"];

    // Little kawaii foam-toy models: soft rounded shapes with dot eyes and rosy cheeks
    const sqBall = new THREE.SphereGeometry(0.5, 16, 12);
    const sqMats = {};
    function sqMat(c) {
      return sqMats[c] || (sqMats[c] = new THREE.MeshStandardMaterial({ color: c, roughness: 0.8 }));
    }
    function makeSquishie(id) {
      const g = new THREE.Group();
      const ball = (c, sx, sy, sz, x, y, z) => {
        const m = new THREE.Mesh(sqBall, sqMat(c));
        m.scale.set(sx, sy, sz);
        m.position.set(x, y, z);
        g.add(m);
        return m;
      };
      const cone = (c, r, h, x, y, z, flip) => {
        const m = new THREE.Mesh(new THREE.ConeGeometry(r, h, 14), sqMat(c));
        m.position.set(x, y, z);
        if (flip) m.rotation.x = Math.PI;
        g.add(m);
        return m;
      };
      let fy = 0.42, fz = 0.47, eye = 0x1a1414;
      if (id === "orange") {
        ball(0xff9a2e, 1, 0.9, 1, 0, 0.45, 0);
        ball(0x4caf50, 0.32, 0.08, 0.18, 0.1, 0.92, 0);
      } else if (id === "strawberry") {
        ball(0xff5c7a, 0.9, 1.05, 0.9, 0, 0.52, 0);
        ball(0x4caf50, 0.55, 0.12, 0.55, 0, 1.02, 0);
        fy = 0.5; fz = 0.43;
      } else if (id === "bun") {
        ball(0xffe3c2, 1.1, 0.75, 1.1, 0, 0.37, 0);
        ball(0xffb3c7, 0.62, 0.3, 0.62, 0, 0.62, 0);
        fy = 0.33; fz = 0.52;
      } else if (id === "icecream") {
        cone(0xe2b07a, 0.3, 0.6, 0, 0.3, 0, true);
        ball(0xffb3d9, 0.76, 0.7, 0.76, 0, 0.82, 0);
        ball(0xff5c7a, 0.16, 0.16, 0.16, 0, 1.2, 0);
        fy = 0.8; fz = 0.36;
      } else if (id === "doughnut") {
        const base = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.17, 10, 22), sqMat(0xe2b07a));
        base.rotation.x = Math.PI / 2;
        base.position.y = 0.17;
        g.add(base);
        const ice = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.15, 10, 22), sqMat(0xff8fc0));
        ice.rotation.x = Math.PI / 2;
        ice.position.y = 0.24;
        g.add(ice);
        fy = 0.16; fz = 0.45;
      } else if (id === "cat") {
        ball(0xffffff, 1, 0.8, 1, 0, 0.4, 0);
        cone(0xffb3c7, 0.13, 0.24, -0.25, 0.82, 0);
        cone(0xffb3c7, 0.13, 0.24, 0.25, 0.82, 0);
        fy = 0.4;
      } else if (id === "panda") {
        ball(0xffffff, 1, 0.85, 1, 0, 0.42, 0);
        ball(0x1a1414, 0.24, 0.24, 0.18, -0.3, 0.84, 0);
        ball(0x1a1414, 0.24, 0.24, 0.18, 0.3, 0.84, 0);
        ball(0x1a1414, 0.2, 0.24, 0.08, -0.15, 0.47, 0.44);
        ball(0x1a1414, 0.2, 0.24, 0.08, 0.15, 0.47, 0.44);
        fy = 0.44; fz = 0.5; eye = 0xffffff;
      } else if (id === "unicorn") {
        ball(0xfff0fa, 1, 0.85, 1, 0, 0.42, 0);
        cone(0xf7d060, 0.08, 0.36, 0, 1.0, 0.12);
        cone(0xffb3c7, 0.1, 0.2, -0.26, 0.86, 0);
        cone(0xffb3c7, 0.1, 0.2, 0.26, 0.86, 0);
        ball(0x9fd8ff, 0.3, 0.3, 0.3, 0, 0.8, -0.3);
        ball(0xc9a8f0, 0.3, 0.3, 0.3, 0.1, 0.55, -0.42);
        ball(0xffb3d9, 0.3, 0.3, 0.3, -0.1, 0.3, -0.42);
      } else if (id === "arcadecyan" || id === "arcadepink" || id === "arcadelime" || id === "arcadeyellow") {
        // Plain glossy ball, same shape the Penny Falls machine itself draws them as
        const bodyHex = { arcadecyan: 0x22d3ee, arcadepink: 0xf472b6, arcadelime: 0xa3e635, arcadeyellow: 0xfacc15 }[id];
        ball(bodyHex, 1, 0.92, 1, 0, 0.45, 0);
        ball(0xffffff, 0.3, 0.16, 0.22, -0.18, 0.72, 0.4);
        fy = 0.42; fz = 0.47;
      }
      [-1, 1].forEach((s) => {
        ball(eye, 0.09, 0.1, 0.06, s * 0.14, fy + 0.03, fz);
        ball(0xff8fa8, 0.13, 0.08, 0.04, s * 0.27, fy - 0.06, fz - 0.05);
      });
      return g;
    }

    // ---- Shop shell shared by new shops ----
    const raisedAreas = [{ minX: CAFE_X - 10.2, maxX: CAFE_X + 10.2, minZ: -8.2, maxZ: 6.2 }];
    function buildShopShell(X, o) {
      const S = { solid: true, camBlock: true };
      const fTex = makeTileTexture(o.floor[0], o.floor[1]);
      fTex.repeat.set(10, 7);
      addBox(20.4, 0.2, 14.4, X, 0.1, -1, new THREE.MeshStandardMaterial({ map: fTex, roughness: 0.6 }), { castShadow: false });
      addBox(20.4, wallH, t, X, wallY, -8, o.wall, S);
      addBox(t, wallH, 14, X - 10, wallY, -1, o.wall, S);
      addBox(t, wallH, 14, X + 10, wallY, -1, o.wall, S);
      [-1, 1].forEach((s) => {
        addBox(2.2, wallH, t, X + s * 8.9, wallY, 6, o.wall, S);
        addBox(3.6, 1.5, t, X + s * 6.0, 0.95, 6, o.wall, S);
        addBox(3.6, 1.5, t, X + s * 6.0, 4.85, 6, o.wall, S);
        addBox(3.6, 2.4, 0.08, X + s * 6.0, 2.9, 6, glassMat, { castShadow: false });
        addBox(2.7, wallH, t, X + s * 2.85, wallY, 6, o.wall, S);
        addBox(0.5, wallH, 0.5, X + s * 10.05, wallY, 6.05, o.trim);
        addBox(0.5, wallH, 0.5, X + s * 10.05, wallY, -8.05, o.trim);
      });
      addBox(3.2, 1.4, t, X, 4.9, 6, o.wall, S);
      addBox(21.2, 0.3, 15.2, X, 5.75, -1, trimWhite, { camBlock: true });
      addBox(21.4, 0.9, 15.4, X, 6.35, -1, o.trim);
      const awnTex = makeTileTexture(o.awning[0], o.awning[1]);
      awnTex.repeat.set(10, 0.5);
      addBox(20.6, 0.14, 2.6, X, 4.75, 7.2, new THREE.MeshStandardMaterial({ map: awnTex, roughness: 0.7 })).rotation.x = 0.28;
      makeSignBoard([o.sign], 8, 1.5, o.signBg, o.signFg, 68, X, 6.55, 6.85, false);
      addBox(3.2, 0.12, 5, X, 0.06, 8.5, pavementMat, { castShadow: false });
      addBox(8, 1.35, 1.2, X, 0.88, -4.5, o.counter, { solid: true });
      addBox(8.2, 0.12, 1.4, X, 1.6, -4.5, counterMat);
      addBox(0.7, 0.5, 0.6, X + 3.1, 1.9, -4.5, darkScreen);
      addBox(1.4, 0.14, 1.4, X, 5.55, -1, lampBulbMat, { castShadow: false });
      raisedAreas.push({ minX: X - 10.2, maxX: X + 10.2, minZ: -8.2, maxZ: 6.2 });
    }

    // ---- Squish Squish, the squishie shop ----
    const SQ_X = 120;
    (function () {
      const X = SQ_X;
      const shelfMat = new THREE.MeshStandardMaterial({ color: 0xfff3fa, roughness: 0.6 });
      buildShopShell(X, {
        wall: new THREE.MeshStandardMaterial({ color: 0xcfeeff, roughness: 0.75 }),
        trim: new THREE.MeshStandardMaterial({ color: 0xff8fc0, roughness: 0.6 }),
        counter: new THREE.MeshStandardMaterial({ color: 0xffe08a, roughness: 0.6 }),
        floor: ["#e8f6ff", "#ffeaf4"], awning: ["#ffd166", "#ff8fc0"],
        sign: "Squish Squish", signBg: "#ff8fc0", signFg: "#ffffff"
      });
      // Shelves full of squishies down both side walls
      [-1, 1].forEach((s) => {
        const sx = X + s * 9.2;
        addBox(1.0, 1.1, 9.4, sx, 0.75, -1.2, shelfMat, { solid: true });
        [1.32, 2.45, 3.55].forEach((sy, row) => {
          addBox(1.0, 0.1, 9.4, sx, sy, -1.2, shelfMat, { castShadow: false });
          for (let i = 0; i < 8; i++) {
            const id = SQUISH_SHOP[(i + row * 3 + (s > 0 ? 4 : 0)) % SQUISH_SHOP.length];
            const m = makeSquishie(id);
            m.scale.setScalar(id === "unicorn" ? 0.78 : 0.62);
            m.position.set(sx, sy + 0.05, -5.3 + i * 1.17);
            m.rotation.y = -s * Math.PI / 2;
            scene.add(m);
          }
        });
      });
      // Jumbo squishies on the middle table and the counter
      const table = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 1.0, 28), shelfMat);
      table.position.set(X, 0.7, 1.4);
      table.castShadow = true;
      scene.add(table);
      colliders.push({ minX: X - 1.3, maxX: X + 1.3, minY: 0.2, maxY: 1.2, minZ: 0.1, maxZ: 2.7, active: true });
      [["unicorn", 0, 0.1], ["panda", -0.85, 0.5], ["bun", 0.85, 0.5], ["cat", -0.5, -0.7], ["orange", 0.5, -0.7]].forEach(([id, ox, oz]) => {
        const m = makeSquishie(id);
        m.scale.setScalar(id === "unicorn" ? 1.2 : 0.85);
        m.position.set(X + ox, 1.2, 1.4 + oz);
        scene.add(m);
      });
      [["strawberry", -1.6], ["icecream", -0.6], ["doughnut", 0.6]].forEach(([id, ox]) => {
        const m = makeSquishie(id);
        m.scale.setScalar(0.6);
        m.position.set(X + ox, 1.66, -4.3);
        scene.add(m);
      });
      // Giant peach bun outside the door
      const giant = makeSquishie("bun");
      giant.scale.setScalar(3.4);
      giant.position.set(X + 6.2, 0, 8.8);
      giant.traverse((o) => { if (o.isMesh) o.castShadow = true; });
      scene.add(giant);
      colliders.push({ minX: X + 4.7, maxX: X + 7.7, minY: 0, maxY: 2.6, minZ: 7.3, maxZ: 10.3, active: true });
      // Signpost
      addBox(0.2, 3.2, 0.2, 62, 1.6, 11.6, lampMetalMat, { solid: true });
      makeSignBoard(["Squish Squish  →"], 3.8, 0.9, "#9fd8ff", "#25252b", 60, 62, 3.1, 11.75, false);
      // A framed picture on the back wall and fairy lights above the door
      addFramedPicture(X - 7, 3.4, -7.9, 0xff8fc0);
      addFairyLights(X, 4.6, 5.7, 16.4, "x", 0xffd98a);
    })();

    const olivia = makeNPC("olivia", "Olivia", {
      skin: "#f2d2bf", top: 0xff9a3c, skirt: 0xfff3e0, lips: "#d27a82",
      hair: 0x16110f, hairDeep: 0x0a0707, hairFront: 0x241a17, hairFront2: 0x1c1412
    }, -37.4, 0, 9.3, 0, "#ffb066");
    const dyer = makeNPC("dyer", "Dyer", {
      male: true, skin: "#a8734d", top: 0xffd166, trousers: 0x3b4a6b,
      hair: 0x141216, hairDeep: 0x0a090c, hairFront: 0x141216, hairFront2: 0x141216,
      hairMinY: 2.92, locks: false
    }, SQ_X, 0.2, -6.4, 0, "#9fd8ff");

    // ==================================================================
    // The gated town: enterable houses, more shops, venues, wildlife
    // ==================================================================
    const BOUNDS = { minX: -110, maxX: 510, minZ: -56, maxZ: 120 };
    const buildings = [
      { name: "Coco's Café", minX: CAFE_X - 10, maxX: CAFE_X + 10, minZ: -8, maxZ: 6, cx: CAFE_X, cz: -1 },
      { name: "Squish Squish", minX: SQ_X - 10, maxX: SQ_X + 10, minZ: -8, maxZ: 6, cx: SQ_X, cz: -1 },
      { name: "Margot's House", minX: -18, maxX: 10, minZ: -22, maxZ: 6, cx: -4, cz: -16, quiet: true }
    ];
    const roomLight = new THREE.PointLight(0xfff0f5, 0, 30, 1.3);
    scene.add(roomLight);

    // A simple building you can walk into. Local z runs from the front wall (0) to the back (D).
    function makeBuilding(X, flip, o) {
      const S = { solid: true, camBlock: true };
      // This house's own architectural style (roof shape, porch, shutters,
      // corner-post shape, and a scale-up), looked up by name - falls back
      // to the existing look and size for anything not in the table, such
      // as shops, the school, or the Arcade.
      const inStyleTable = Object.prototype.hasOwnProperty.call(HOUSE_STYLES, o.name || "");
      const hStyle = HOUSE_STYLES[o.name] || {};
      const roofStyle = o.roofStyle || hStyle.roofStyle || "hip";
      const cornerStyle = o.cornerStyle || hStyle.cornerStyle || "square";
      const shutterHex = o.shutters !== undefined ? o.shutters : hStyle.shutters;
      const hasPorch = o.porch !== undefined ? o.porch : !!hStyle.porch;
      // Phase 4: every named house gets a bit more floor space and a
      // taller ceiling than the shared default, so houses read as roomier
      // without changing anything's relative layout - furnishHouse() places
      // pieces off B.W/B.D, so the extra space just opens up more room
      // around them rather than causing any overlap.
      const wBonus = o.wBonus !== undefined ? o.wBonus : inStyleTable ? 2 : 0;
      const dBonus = o.dBonus !== undefined ? o.dBonus : inStyleTable ? 1.5 : 0;
      const wallHBonus = o.wallHBonus !== undefined ? o.wallHBonus : inStyleTable ? 1.2 : 0;
      const W = o.W + wBonus, D = o.D + dBonus;
      // wallH/wallY shadow the module-level constants of the same name for
      // this building only - every other building (shops, school, Margot's
      // own bespoke house) keeps reading the original, unshadowed 5.4.
      const wallH = 5.4 + wallHBonus;
      const wallY = 0.2 + wallH / 2;
      const wallTop = 0.2 + wallH;
      const zBase = o.zBase || [6, 32]; // [south-row z, north-row z] - which road this building faces
      const zf = (lz) => (flip ? zBase[1] + lz : zBase[0] - lz);
      const zc = zf(D / 2);
      // A light brick texture on the walls and roof tiles on the roof, tinted
      // by this building's own colours - applies everywhere automatically,
      // ahead of the per-house architecture/colour pass that comes later.
      // o.wall is cloned so this building's texture scale doesn't leak onto
      // another building sharing the same colour; roofBoxMat is its own clone
      // too, kept separate from o.trim (which is still used, untextured, for
      // the thin corner posts further down).
      if (o.wall) {
        o.wall = o.wall.clone();
        o.wall.map = makeBrickTexture();
        o.wall.map.repeat.set(Math.max(2, Math.round(W / 2.6)), 2);
      }
      let roofBoxMat = o.trim;
      if (o.pitch) {
        o.pitch = o.pitch.clone();
        o.pitch.map = makeRoofTileTexture();
        o.pitch.map.repeat.set(3, 3);
      } else if (o.trim) {
        roofBoxMat = o.trim.clone();
        roofBoxMat.map = makeRoofTileTexture();
        roofBoxMat.map.repeat.set(Math.max(2, Math.round(W / 2.4)), Math.max(2, Math.round(D / 2.4)));
      }
      const fTex = makeTileTexture(o.floor[0], o.floor[1]);
      fTex.repeat.set(W / 2, D / 2);
      addBox(W + 0.4, 0.2, D + 0.4, X, 0.1, zc, new THREE.MeshStandardMaterial({ map: fTex, roughness: 0.6 }), { castShadow: false });
      addBox(W + 0.4, wallH, t, X, wallY, zf(D), o.wall, S);
      addBox(t, wallH, D, X - W / 2, wallY, zc, o.wall, S);
      addBox(t, wallH, D, X + W / 2, wallY, zc, o.wall, S);
      const doorW = o.doorW || 3.2;
      const secW = (W - doorW) / 2;
      [-1, 1].forEach((s) => {
        const cx = X + s * (doorW / 2 + secW / 2);
        addBox(secW + 0.2, wallH, t, cx, wallY, zf(0), o.wall, S);
        const pw = Math.min(secW - 1.8, 3.6);
        if (pw > 1) {
          addBox(pw + 0.4, 2.6, 0.1, cx, 3.0, zf(-0.24), trimWhite, { castShadow: false });
          addBox(pw, 2.2, 0.14, cx, 3.0, zf(-0.26), paneMat, { castShadow: false });
          if (shutterHex != null) {
            const shutMat = M(shutterHex, 0.7);
            [-1, 1].forEach((sx) => addBox(0.5, 2.3, 0.12, cx + (sx * (pw + 0.9)) / 2, 3.0, zf(-0.25), shutMat, { castShadow: false }));
          }
        }
        const cornerX = X + s * (W / 2 + 0.05);
        if (cornerStyle === "round") {
          [zf(-0.05), zf(D + 0.05)].forEach((cz2) => {
            const col = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, wallH, 10), o.trim);
            col.position.set(cornerX, wallY, cz2);
            col.castShadow = true;
            scene.add(col);
          });
        } else {
          addBox(0.5, wallH, 0.5, cornerX, wallY, zf(-0.05), o.trim);
          addBox(0.5, wallH, 0.5, cornerX, wallY, zf(D + 0.05), o.trim);
        }
      });
      // The door opening stays a fixed, walkable height regardless of
      // ceiling height; the lintel above it stretches to fill whatever gap
      // is left up to this building's own (possibly taller) wall top.
      const doorH = 4.2;
      const lintelH = wallTop - doorH;
      addBox(doorW, lintelH, t, X, doorH + lintelH / 2, zf(0), o.wall, S);
      // A swinging door across most of the opening, hinged on one side,
      // that eases open as Margot approaches and closes again once she
      // moves off.
      addSwingDoor(X - doorW / 2 + 0.15, zf(0), doorW - 0.3, doorH - 0.3, o.trim || trimWhite, 1, 4.2);
      const fasciaY = wallTop + 0.15;
      addBox(W + 1.2, 0.3, D + 1.2, X, fasciaY, zc, trimWhite, { camBlock: true });
      const roofBoxY = fasciaY + 0.15 + 0.45;
      const coneY = fasciaY + 0.15 + 1.9;
      const pitchedSignY = doorH + 0.75;
      if (o.pitch && roofStyle === "gable") {
        addGableRoof(X, zc, W, D, o.pitch, fasciaY);
        if (o.sign) makeSignBoard([o.sign], 3.6, 0.74, o.signBg, o.signFg, 58, X, pitchedSignY, zf(-0.3), flip);
      } else if (o.pitch) {
        const r = new THREE.Mesh(new THREE.ConeGeometry((W + 2.4) / Math.SQRT2, 3.8, 4), o.pitch);
        r.position.set(X, coneY, zc);
        r.rotation.y = Math.PI / 4;
        r.scale.set(1, 1, (D + 2.4) / (W + 2.4));
        r.castShadow = true;
        scene.add(r);
        if (o.sign) makeSignBoard([o.sign], 3.6, 0.74, o.signBg, o.signFg, 58, X, pitchedSignY, zf(-0.3), flip);
      } else {
        addBox(W + 1.4, 0.9, D + 1.4, X, roofBoxY, zc, roofBoxMat);
        if (o.sign) makeSignBoard([o.sign], o.signW || 8, 1.5, o.signBg, o.signFg, o.signSize || 66, X, roofBoxY + 0.2, zf(-0.85), flip);
      }
      if (o.awning) {
        const aTex = makeTileTexture(o.awning[0], o.awning[1]);
        aTex.repeat.set(W / 2, 0.5);
        addBox(W + 0.2, 0.14, 2.6, X, doorH + 0.55, zf(-1.2), new THREE.MeshStandardMaterial({ map: aTex, roughness: 0.7 })).rotation.x = flip ? -0.28 : 0.28;
      }
      if (hasPorch) {
        // A small gabled canopy over the door with two white support posts,
        // for houses whose style calls for a front porch.
        const aTex = makeTileTexture("#ffffff", "#f0f0f0");
        aTex.repeat.set(doorW / 1.4, 0.5);
        addBox(doorW + 1.6, 0.14, 2.2, X, doorH + 0.35, zf(-1.0), new THREE.MeshStandardMaterial({ map: aTex, roughness: 0.6 })).rotation.x = flip ? -0.24 : 0.24;
        [-1, 1].forEach((s) => addBox(0.18, 3.1, 0.18, X + (s * doorW) / 2 + s * 0.3, 1.55, zf(-1.9), trimWhite, { castShadow: false }));
      }
      addBox(3.2, 0.12, 5, X, 0.06, zf(-2.5), pavementMat, { castShadow: false });
      addBox(1.4, 0.14, 1.4, X, wallTop - 0.05, zc, lampBulbMat, { castShadow: false });
      // Street dressing for every named house: a low picket fence either side
      // of the front walkway, a flowerbed in one corner, a bench in the
      // other. Driven entirely by this building's own W/doorW/zf, so it
      // applies to any house automatically with no per-house coordinates.
      if (/house/i.test(o.name || "")) {
        const fenceZ = -1.0;
        const gapHalf = 1.8; // a little wider than the 3.2-wide front walkway
        const fenceSeg = (fx1, fx2) => {
          const len = fx2 - fx1;
          if (len <= 0.4) return;
          const mx = (fx1 + fx2) / 2;
          const fz = zf(fenceZ);
          addBox(len, 0.1, 0.08, mx, 0.55, fz, houseFenceMat, { castShadow: false });
          addBox(len, 0.1, 0.08, mx, 0.8, fz, houseFenceMat, { castShadow: false });
          const posts = Math.max(1, Math.round(len / 1.1));
          for (let i = 0; i <= posts; i++) {
            addBox(0.1, 0.85, 0.1, fx1 + (len * i) / posts, 0.42, fz, houseFenceMat, { castShadow: false });
          }
          colliders.push({ minX: fx1 - 0.1, maxX: fx2 + 0.1, minY: 0, maxY: 0.9, minZ: fz - 0.3, maxZ: fz + 0.3, active: true });
        };
        fenceSeg(X - W / 2 + 0.2, X - gapHalf);
        fenceSeg(X + gapHalf, X + W / 2 - 0.2);

        // Flowerbed in one front corner
        const bedX = X - W / 2 + 1.2;
        const bedZ = zf(fenceZ + 0.6);
        addBox(1.4, 0.3, 0.9, bedX, 0.15, bedZ, houseBedMat, { castShadow: false });
        for (let i = 0; i < 5; i++) {
          const bloom = new THREE.Mesh(bloomGeo, flowerMats[i % flowerMats.length]);
          bloom.position.set(bedX - 0.5 + i * 0.26, 0.42, bedZ + (i % 2 === 0 ? -0.12 : 0.12));
          bloom.castShadow = false;
          scene.add(bloom);
        }

        // A small bench in the other front corner, facing the house
        const benchX = X + W / 2 - 1.3;
        const benchZ = zf(fenceZ + 0.6);
        const backZ = benchZ + (flip ? -0.21 : 0.21);
        addBox(1.5, 0.08, 0.5, benchX, 0.48, benchZ, houseBenchMat, { castShadow: false });
        addBox(1.5, 0.45, 0.08, benchX, 0.7, backZ, houseBenchMat, { castShadow: false });
        [-0.6, 0.6].forEach((lx) => addBox(0.08, 0.46, 0.45, benchX + lx, 0.24, benchZ, houseBenchMat, { castShadow: false }));
      }
      const area = {
        name: o.name, cx: X, cz: zc,
        minX: X - W / 2 - 0.2, maxX: X + W / 2 + 0.2,
        minZ: Math.min(zf(0), zf(D)) - 0.2, maxZ: Math.max(zf(0), zf(D)) + 0.2
      };
      raisedAreas.push(area);
      buildings.push(area);
      return {
        X, flip, zf, zc, W, D,
        box: (w, h, d, lx, y, lz, mat, opts) => addBox(w, h, d, X + lx, y, zf(lz), mat, opts),
        yawOut: flip ? Math.PI : 0
      };
    }
    const M = (c, r) => new THREE.MeshStandardMaterial({ color: c, roughness: r === undefined ? 0.7 : r });

    // Shared props for every house's front-garden dressing (built once and
    // reused by makeBuilding, rather than a fresh material/geometry per house).
    const houseFenceMat = M(0xffffff, 0.6);
    const houseBedMat = M(0x6b4a33, 0.9);
    const houseBenchMat = M(0x8a5a33, 0.75);
    houseBenchMat.map = makePlankTexture();
    houseBenchMat.map.repeat.set(2, 1);
    const bloomGeo = new THREE.SphereGeometry(0.14, 6, 5);
    const flowerMats = [0xff6fae, 0xffd21f, 0xff8a5c, 0xffffff].map((c) => M(c, 0.5));

    // Per-house architectural variety, looked up by name inside makeBuilding
    // so no call site needs to change. Keeps the current footprint/scale -
    // only roof shape, porch, shutters and corner-post style vary, so no
    // two houses read as clones even while sharing the same builder.
    const HOUSE_STYLES = {
      "Stella's House": { roofStyle: "hip", porch: false, shutters: null, cornerStyle: "round" },
      "Olivia's House": { roofStyle: "gable", porch: true, shutters: 0xffffff, cornerStyle: "square" },
      "Dotty's House": { roofStyle: "hip", porch: false, shutters: 0xe23b4e, cornerStyle: "round" },
      "Poppy's House": { roofStyle: "gable", porch: true, shutters: 0x2e9e6b, cornerStyle: "square" },
      "Freya's House": { roofStyle: "hip", porch: true, shutters: 0x2c3e70, cornerStyle: "square" },
      "Megan's House": { roofStyle: "gable", porch: false, shutters: 0xff4f9a, cornerStyle: "round" },
      "Eve's House": { roofStyle: "hip", porch: true, shutters: null, cornerStyle: "square" },
      "Coco's House": { roofStyle: "gable", porch: true, shutters: 0x8a5a3c, cornerStyle: "round" },
      "Creepy House": { roofStyle: "gable", porch: false, shutters: 0x1c1b20, cornerStyle: "square" }
    };
    // A simple ridge-and-two-slopes gable roof, as an alternative to the
    // existing four-sided pyramid/hip roof, built from two tilted slabs
    // meeting at a ridge cap running along the building's width (X axis).
    function addGableRoof(X, zc, W, D, mat, eaves) {
      eaves = eaves === undefined ? 5.75 : eaves;
      const run = (D + 2.4) / 2;
      const rise = 2.6;
      const len = Math.sqrt(run * run + rise * rise);
      const ang = Math.atan2(rise, run);
      [-1, 1].forEach((s) => {
        const slab = new THREE.Mesh(new THREE.BoxGeometry(W + 2.6, 0.22, len), mat);
        slab.position.set(X, eaves + rise / 2, zc + (s * run) / 2);
        slab.rotation.x = s * ang;
        slab.castShadow = true;
        scene.add(slab);
      });
      addBox(W + 2.8, 0.3, 0.3, X, eaves + rise, zc, mat, { castShadow: false });
      addBox(0.3, rise + 0.3, 0.3, X - (W + 2.6) / 2, eaves + rise / 2, zc, mat, { castShadow: false });
      addBox(0.3, rise + 0.3, 0.3, X + (W + 2.6) / 2, eaves + rise / 2, zc, mat, { castShadow: false });
    }

    // ---- Phase 5: shared cosy-interior touches, usable by any room ----
    // These two helpers are called from some IIFEs that run very early in
    // the script (Coco's Café, Squish Squish), long before later-declared
    // module-level consts such as M() exist - so, deliberately, neither
    // function depends on any const declared outside itself. Every shared
    // prop is cached lazily as a property of the function itself instead,
    // which is safe to touch on first call no matter how early that is.

    // A warm, always-on glow (indoor fairy lights aren't tied to the
    // day/night cycle the way streetlamps are) in a colour of the caller's
    // choosing, reused across every string rather than a fresh material
    // per light.
    function fairyMat(hex) {
      if (!fairyMat._cache) fairyMat._cache = {};
      if (!fairyMat._cache[hex]) {
        fairyMat._cache[hex] = new THREE.MeshStandardMaterial({ color: hex, emissive: hex, emissiveIntensity: 1.1 });
      }
      return fairyMat._cache[hex];
    }
    // A short string of warm fairy-light bulbs along a wire, in world space.
    // axis "x" strings them left-right, "z" strings them front-back.
    function addFairyLights(x, y, z, length, axis, hex, count) {
      if (!addFairyLights._bulbGeo) addFairyLights._bulbGeo = new THREE.SphereGeometry(0.07, 8, 6);
      if (!addFairyLights._wireMat) addFairyLights._wireMat = new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.8 });
      count = count || Math.max(3, Math.round(length / 0.55));
      if (axis === "x") addBox(length, 0.02, 0.02, x, y, z, addFairyLights._wireMat, { castShadow: false });
      else addBox(0.02, 0.02, length, x, y, z, addFairyLights._wireMat, { castShadow: false });
      for (let i = 0; i < count; i++) {
        const f = count === 1 ? 0.5 : i / (count - 1);
        const off = (f - 0.5) * length;
        const bulb = new THREE.Mesh(addFairyLights._bulbGeo, fairyMat(hex));
        bulb.position.set(x + (axis === "x" ? off : 0), y - 0.05, z + (axis === "z" ? off : 0));
        bulb.castShadow = false;
        scene.add(bulb);
      }
    }
    // A small framed picture: a white frame with a coloured "canvas" inset,
    // flat against a wall. rotY picks which wall it faces (0 = +z facing);
    // the canvas is nudged a touch along that facing direction so it never
    // z-fights with the frame behind it. Uses trimWhite (already defined
    // very early, well before this function is first called) but not M(),
    // since M() itself isn't defined yet the first time this runs.
    function addFramedPicture(x, y, z, hex, rotY) {
      rotY = rotY || 0;
      const nx = Math.sin(rotY), nz = Math.cos(rotY);
      const frame = addBox(1.0, 1.3, 0.08, x, y, z, trimWhite, { castShadow: false });
      const canvasMat = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.5 });
      const canvas = addBox(0.8, 1.1, 0.1, x + nx * 0.03, y, z + nz * 0.03, canvasMat, { castShadow: false });
      frame.rotation.y = rotY;
      canvas.rotation.y = rotY;
    }

    // A single door leaf, hinged at (hingeX, hingeZ), that eases open as
    // the player comes within `reach` and swings shut again once they
    // leave - checked every frame in updateExtras(). openSign picks which
    // side of the hinge the leaf (and its swing) extends toward.
    function addSwingDoor(hingeX, hingeZ, width, height, mat, openSign, reach) {
      const pivot = new THREE.Group();
      pivot.position.set(hingeX, height / 2, hingeZ);
      const door = new THREE.Mesh(new THREE.BoxGeometry(width, height, 0.08), mat);
      door.position.x = openSign * width / 2;
      door.castShadow = true;
      pivot.add(door);
      scene.add(pivot);
      swingDoors.push({ pivot, x: hingeX, z: hingeZ, openAngle: openSign * -1.1, reach: reach || 4.2, angle: 0 });
      return pivot;
    }

    function furnishHouse(B, accentHex) {
      const acc = M(accentHex);
      const L = -B.W / 2, R = B.W / 2;
      B.box(3.4, 0.75, 3.8, L + 2.4, 0.58, B.D - 2.4, trimWhite, { solid: true });
      B.box(3.2, 0.3, 2.9, L + 2.4, 1.02, B.D - 2.7, acc);
      B.box(1.2, 0.25, 0.6, L + 2.4, 1.05, B.D - 0.95, trimWhite);
      // A patterned rug in this house's own accent colour, rather than a
      // flat rectangle of colour.
      const hexStr = "#" + accentHex.toString(16).padStart(6, "0");
      const rugTex = makeTileTexture("#ffffff", hexStr);
      rugTex.repeat.set(2.5, 1.9);
      B.box(5, 0.05, 3.8, 1.2, 0.225, B.D / 2, new THREE.MeshStandardMaterial({ map: rugTex, roughness: 0.9 }), { castShadow: false });
      B.box(3.8, 0.75, 1.4, R - 2.7, 0.58, B.D - 1.3, acc, { solid: true });
      B.box(3.8, 1.3, 0.35, R - 2.7, 0.95, B.D - 0.55, acc, { solid: true });
      B.box(1.6, 0.8, 1.2, R - 2.7, 0.6, B.D - 3.8, trimWhite, { solid: true });
      B.box(1.1, 3.3, 2.4, L + 0.9, 1.85, 2.4, trimWhite, { solid: true });
      B.box(0.7, 0.7, 0.7, R - 1.0, 0.55, 1.2, cafeTrim, { solid: true });
      const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.7, 12, 10), bushMat);
      leaf.position.set(B.X + R - 1.0, 1.5, B.zf(1.2));
      scene.add(leaf);
      // Cosy touches: a framed picture on the back wall and a string of
      // warm fairy lights along the top of the front wall, both tinted in
      // this house's own accent colour so each house keeps its own feel.
      addFramedPicture(B.X - 2.5, 3.3, B.zf(B.D - 0.08), accentHex);
      addFairyLights(B.X, 4.6, B.zf(0.3), B.W - 4, "x", 0xffd98a);

      // Phase 6 interactive touches, all in this house's own accent colour.
      // A bouncy bed: pressing E on the existing bed gives Margot a big jump.
      bounceBeds.push({ x: B.X + L + 2.4, z: B.zf(B.D - 2.4) });
      // A sittable sofa, on top of the existing sofa seat box.
      seats.push({ x: B.X + R - 2.7, z: B.zf(B.D - 1.3), y: 0.98, heading: flipAwareHeading(B) });
      // A TV on the back wall, opposite the sofa, forever cycling colour.
      const screenMat = new THREE.MeshStandardMaterial({ color: 0x222233, emissive: 0x222233, emissiveIntensity: 0.7 });
      B.box(2.2, 1.3, 0.1, L + 2.2, 2.4, B.D - 0.08, screenMat, { castShadow: false });
      B.box(2.4, 1.5, 0.08, L + 2.2, 2.4, B.D - 0.14, trimWhite, { castShadow: false });
      cyclingTVs.push({ mat: screenMat, hue: Math.random() });
      // A light switch by the front door, wired to its own room light -
      // independent of the day/night cycle, so it stays how it's left.
      B.box(0.3, 0.42, 0.08, -B.W / 2 + 1.5, 1.3, 0.12, trimWhite, { castShadow: false });
      const roomLight = new THREE.PointLight(0xfff0f0, 0.8, 15, 1.4);
      roomLight.position.set(B.X, 4.8, B.zf(B.D / 2));
      scene.add(roomLight);
      lightSwitches.push({ x: B.X - B.W / 2 + 1.5, z: B.zf(0.15), on: true, light: roomLight, onIntensity: 0.8 });
    }
    // A reasonable, approximate facing for sitting on a house's own sofa -
    // precise orientation doesn't matter much for a quick sit-down.
    function flipAwareHeading(B) {
      return B.flip ? 0 : Math.PI;
    }

    function shopFittings(B, counterMat2, goods) {
      const shelfMat = M(0xfdfbf7, 0.6);
      B.box(7, 1.35, 1.2, 0, 0.88, B.D - 3.5, counterMat2, { solid: true });
      B.box(7.2, 0.12, 1.4, 0, 1.6, B.D - 3.5, counterMat);
      B.box(0.7, 0.5, 0.6, 2.6, 1.9, B.D - 3.5, darkScreen);
      const len = B.D - 5;
      [-1, 1].forEach((s) => {
        const lx = s * (B.W / 2 - 0.8);
        B.box(1.0, 1.1, len, lx, 0.75, len / 2 + 0.8, shelfMat, { solid: true });
        [1.32, 2.45, 3.55].forEach((sy, row) => {
          B.box(1.0, 0.1, len, lx, sy, len / 2 + 0.8, shelfMat, { castShadow: false });
          for (let i = 0; i * 1.05 < len - 0.6; i++) {
            const g = goods[(i * 3 + row * 5 + (s > 0 ? 2 : 0)) % goods.length];
            B.box(g[1], g[2], g[3], lx, sy + 0.05 + g[2] / 2, 1.2 + i * 1.05, M(g[0]), { castShadow: false });
          }
        });
      });
      // A framed picture on the back wall (clear of the wall-mounted
      // screen) and fairy lights along the front, in the shop's own
      // counter colour.
      addFramedPicture(B.X - 6, 3.4, B.zf(B.D - 0.08), counterMat2.color.getHex());
      addFairyLights(B.X, 4.6, B.zf(0.3), B.W - 4, "x", 0xffd98a);
    }

    // ---- Houses ----
    const stellaHouse = makeBuilding(0, true, { W: 18, D: 12, name: "Stella's House", wall: lilacWall, trim: trimWhite, floor: ["#e9dcff", "#ffffff"], pitch: purpleRoof, sign: "Stella", signBg: "#5b2f9e", signFg: "#ffffff" });
    furnishHouse(stellaHouse, 0x8e5bd6);
    [-9, 9].forEach((tx) => {
      const tower = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 7.6, 20), lilacWall);
      tower.position.set(tx, 3.8, 31.6);
      tower.castShadow = true;
      scene.add(tower);
      cameraBlockers.push(tower);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(2.0, 3, 20), purpleRoof);
      cap.position.set(tx, 9.1, 31.6);
      cap.castShadow = true;
      scene.add(cap);
    });
    const HOUSES = [
      ["Olivia", -40, false, 0xffb066, 0xe2742b, ["#ffe6cc", "#ffffff"], 0xff9a3c, "#ff7a1a"],
      ["Dotty", -90, false, 0xfff1dc, 0xe23b4e, ["#ffe0e0", "#ffffff"], 0xe23b4e, "#e23b4e"],
      ["Poppy", 60, false, 0xb9e6b0, 0x2e9e6b, ["#e2f7dc", "#ffffff"], 0x2e9e6b, "#2e9e6b"]
    ];
    HOUSES.forEach(([nm, hx, flip, wallC, roofC, floorC, accentC, signBg]) => {
      const B = makeBuilding(hx, flip, { W: 16, D: 12, name: nm + "'s House", wall: M(wallC), trim: trimWhite, floor: floorC, pitch: M(roofC, 0.65), sign: nm, signBg: signBg, signFg: "#ffffff" });
      furnishHouse(B, accentC);
    });

    // Freya, Megan and Eve live on Bramble Row, the second street, rather
    // than the main road - same house style, just facing the other street.
    const BRAMBLE_HOUSES = [
      ["Freya", -70, true, 0xa9d4ff, 0x2c3e70, ["#dcecff", "#ffffff"], 0x4f79b8, "#2c3e70"],
      ["Megan", 30, true, 0xffe08a, 0xff4f9a, ["#fff3c7", "#ffe3f1"], 0xff4f9a, "#ff4f9a"],
      ["Eve", 120, true, 0xbfeedd, 0x2aa6a6, ["#dff7ef", "#ffffff"], 0x2aa6a6, "#2aa6a6"]
    ];
    BRAMBLE_HOUSES.forEach(([nm, hx, flip, wallC, roofC, floorC, accentC, signBg]) => {
      const B = makeBuilding(hx, flip, { W: 16, D: 12, zBase: ROAD2_Z, name: nm + "'s House", wall: M(wallC), trim: trimWhite, floor: floorC, pitch: M(roofC, 0.65), sign: nm, signBg: signBg, signFg: "#ffffff" });
      furnishHouse(B, accentC);
    });

    // ---- Street name signs ----
    (function () {
      const post = (x, z, h) => addBox(0.12, h, 0.12, x, h / 2, z, lampMetalMat, { solid: true, castShadow: false });
      post(100, 13.0, 3.4);
      makeSignBoard(["High Street"], 5.2, 0.9, "#2c3e70", "#ffffff", 50, 100, 3.6, 13.0, false);
      post(-70, 71.0, 3.4);
      makeSignBoard(["Bramble Row"], 5.6, 0.9, "#8a5a3c", "#fff1dc", 48, -70, 3.6, 71.0, false);
      post(89, 50.5, 3.0);
      makeSignBoard(["Acorn Walk"], 4.6, 0.8, "#2e9e6b", "#ffffff", 48, 89, 3.2, 50.5, false);
    })();

    // ---- Shops ----
    const SHOP_SPOTS = [
      { kind: "cafe", x: CAFE_X, z: -3.0, label: "Order from Coco" },
      { kind: "squish", x: SQ_X, z: -3.0, label: "Shop with Dyer" }
    ];
    function makeShop(kind, label, X, flip, o, counterHex, goods) {
      const B = makeBuilding(X, flip, Object.assign({ W: 20, D: 14, trim: M(o.trimHex) }, o));
      shopFittings(B, M(counterHex, 0.6), goods);
      SHOP_SPOTS.push({ kind, x: X, z: B.zf(B.D - 5.4), label });
      return B;
    }
    makeShop("pandota", "Shop at Pandota", 190, false, {
      W: 18, name: "Pandota", wall: M(0xfdf6f0), trimHex: 0x1c1b20, floor: ["#f4ece4", "#ffffff"],
      awning: ["#1c1b20", "#f7d060"], sign: "PANDOTA", signBg: "#1c1b20", signFg: "#f7d060"
    }, 0x1c1b20, [[0xf7d060, 0.3, 0.3, 0.3], [0xe8ebf0, 0.3, 0.25, 0.3], [0xffb3d1, 0.35, 0.2, 0.35], [0xf7d060, 0.25, 0.4, 0.25]]);
    makeShop("meal", "Shop at Sumpermarkey", 225, false, {
      name: "Sumpermarkey", wall: M(0xeaf7e6), trimHex: 0x2e9e6b, floor: ["#e6f0e3", "#ffffff"],
      awning: ["#2e9e6b", "#ffffff"], sign: "Sumpermarkey", signBg: "#2e9e6b", signFg: "#ffffff"
    }, 0x2e9e6b, [[0xe23b4e, 0.5, 0.6, 0.5], [0xffd84d, 0.5, 0.5, 0.5], [0x4f79b8, 0.4, 0.7, 0.4], [0xff9a3c, 0.5, 0.4, 0.5], [0x9fe0c6, 0.45, 0.65, 0.45]]);
    makeShop("primarny", "Shop at Primarny", 260, false, {
      name: "Primarny", wall: M(0xe9f6ff), trimHex: 0x2aa6a6, floor: ["#e3f1f7", "#ffffff"],
      awning: ["#2aa6a6", "#ffffff"], sign: "PRIMARNY", signBg: "#2aa6a6", signFg: "#ffffff"
    }, 0x2aa6a6, [[0xff4f9a, 0.7, 0.75, 0.12], [0xc9a8f0, 0.7, 0.75, 0.12], [0x8fd3ff, 0.7, 0.75, 0.12], [0xffd84d, 0.7, 0.75, 0.12], [0x1c1b20, 0.7, 0.75, 0.12], [0xf8f6f3, 0.7, 0.75, 0.12]]);
    const hbShop = makeShop("home", "Shop at H&B", 295, false, {
      name: "H&B", wall: M(0xfff6e0), trimHex: 0xff9a3c, floor: ["#f7ecd6", "#ffffff"],
      awning: ["#ff9a3c", "#ffffff"], sign: "H&B Home", signBg: "#ff9a3c", signFg: "#ffffff"
    }, 0xff9a3c, [[0xc98a4b, 0.6, 0.5, 0.5], [0x9fe0c6, 0.4, 0.7, 0.4], [0xffb3d1, 0.5, 0.4, 0.5], [0x4caf50, 0.45, 0.6, 0.45]]);

    // ---- The Arcade: a big, neon-lit games room with a real Penny Falls machine ----
    const ARCADE_X = 350;
    const arcade = makeBuilding(ARCADE_X, false, {
      W: 34, D: 18, doorW: 4.4,
      name: "Arcade", wall: M(0x241b3d), trim: M(0xff2fb0, 0.3), floor: ["#180f2c", "#2a1f4a"],
      awning: ["#ff2fb0", "#2fe0ff"], sign: "ARCADE", signW: 10, signSize: 76, signBg: "#120a24", signFg: "#2fe0ff"
    });
    const arcadeNeonPink = M(0xff2fb0, 0.25);
    arcadeNeonPink.emissive = new THREE.Color(0xff2fb0);
    arcadeNeonPink.emissiveIntensity = 0.55;
    const arcadeNeonCyan = M(0x2fe0ff, 0.25);
    arcadeNeonCyan.emissive = new THREE.Color(0x2fe0ff);
    arcadeNeonCyan.emissiveIntensity = 0.55;
    // Glowing skirting strips along both side walls
    arcade.box(0.1, 0.5, arcade.D - 1, -arcade.W / 2 + 0.3, 0.3, arcade.D / 2, arcadeNeonCyan, { castShadow: false });
    arcade.box(0.1, 0.5, arcade.D - 1, arcade.W / 2 - 0.3, 0.3, arcade.D / 2, arcadeNeonPink, { castShadow: false });
    // A row of plain decorative cabinets along the back wall, just for atmosphere
    // (one slot is left free for the real claw machine, built further down)
    [-11, -5.5, 5.5].forEach((lx, i) => {
      const glowMat = i % 2 ? arcadeNeonCyan : arcadeNeonPink;
      arcade.box(1.8, 2.6, 1.3, lx, 1.3, arcade.D - 1.4, M(0x16102a), { solid: true });
      arcade.box(1.2, 1.1, 0.1, lx, 1.9, arcade.D - 0.76, glowMat, { castShadow: false });
    });
    // The star attraction: a real coin-pusher machine Margot can actually play.
    // Pushed back against the rear wall (alongside the decorative cabinets)
    // rather than sitting in the middle of the floor, to leave the room open
    // for more machines later.
    const ARCADE_MACHINE_Z = arcade.D - 1.4;
    const ARCADE_MACHINE = { x: ARCADE_X, z: arcade.zf(ARCADE_MACHINE_Z) };
    ARCADE_MACHINE.frontX = ARCADE_MACHINE.x;
    ARCADE_MACHINE.frontZ = arcade.zf(ARCADE_MACHINE_Z - 2.6);
    arcade.box(2.6, 0.5, 2.0, 0, 0.25, ARCADE_MACHINE_Z, M(0x16102a), { solid: true });                 // plinth
    arcade.box(2.3, 3.3, 1.7, 0, 2.15, ARCADE_MACHINE_Z, M(0x2a2048), { solid: true });                  // cabinet body
    arcade.box(1.9, 1.5, 0.1, 0, 2.7, ARCADE_MACHINE_Z - 0.88, M(0x0a0714, 0.4), { castShadow: false });     // dark glass front
    arcade.box(1.6, 0.9, 0.14, 0, 2.55, ARCADE_MACHINE_Z - 0.92, M(0xc9d8ff, 0.3), { castShadow: false }).material.emissive = new THREE.Color(0x8fd3ff);
    arcade.box(2.4, 0.5, 1.8, 0, 3.95, ARCADE_MACHINE_Z, arcadeNeonPink, { castShadow: false });         // glowing marquee
    const machineSign = makeSignBoard(["PENNY", "FALLS"], 2.4, 1.1, "#120a24", "#ffd21f", 48, ARCADE_MACHINE.x, 4.0, arcade.zf(ARCADE_MACHINE_Z - 0.9), false);
    colliders.push({ minX: ARCADE_MACHINE.x - 1.3, maxX: ARCADE_MACHINE.x + 1.3, minY: 0, maxY: 4.4, minZ: Math.min(arcade.zf(ARCADE_MACHINE_Z - 1), arcade.zf(ARCADE_MACHINE_Z + 1)), maxZ: Math.max(arcade.zf(ARCADE_MACHINE_Z - 1), arcade.zf(ARCADE_MACHINE_Z + 1)), active: true });

    // Machine two: a seaside-themed claw machine, on the same back wall as Penny
    // Falls, in the slot freed up from the decorative cabinets above. More
    // machines can go in the remaining free slots along this wall later.
    const CLAW_MACHINE_LX = 11;
    const CLAW_MACHINE = { x: ARCADE_X + CLAW_MACHINE_LX, z: arcade.zf(ARCADE_MACHINE_Z) };
    CLAW_MACHINE.frontX = CLAW_MACHINE.x;
    CLAW_MACHINE.frontZ = arcade.zf(ARCADE_MACHINE_Z - 2.6);
    arcade.box(2.6, 0.5, 2.0, CLAW_MACHINE_LX, 0.25, ARCADE_MACHINE_Z, M(0x0a1a2a), { solid: true });                 // plinth
    arcade.box(2.3, 3.3, 1.7, CLAW_MACHINE_LX, 2.15, ARCADE_MACHINE_Z, M(0x0e2a40), { solid: true });                  // cabinet body
    arcade.box(1.9, 1.5, 0.1, CLAW_MACHINE_LX, 2.7, ARCADE_MACHINE_Z - 0.88, M(0x07131f, 0.4), { castShadow: false }); // dark glass front
    arcade.box(1.6, 0.9, 0.14, CLAW_MACHINE_LX, 2.55, ARCADE_MACHINE_Z - 0.92, M(0xc9f3ff, 0.3), { castShadow: false }).material.emissive = new THREE.Color(0x8ff0ff);
    arcade.box(2.4, 0.5, 1.8, CLAW_MACHINE_LX, 3.95, ARCADE_MACHINE_Z, arcadeNeonCyan, { castShadow: false });        // glowing marquee
    makeSignBoard(["CLAW", "GRAB!"], 2.4, 1.1, "#061824", "#5ff0ff", 48, CLAW_MACHINE.x, 4.0, arcade.zf(ARCADE_MACHINE_Z - 0.9), false);
    colliders.push({ minX: CLAW_MACHINE.x - 1.3, maxX: CLAW_MACHINE.x + 1.3, minY: 0, maxY: 4.4, minZ: Math.min(arcade.zf(ARCADE_MACHINE_Z - 1), arcade.zf(ARCADE_MACHINE_Z + 1)), maxZ: Math.max(arcade.zf(ARCADE_MACHINE_Z - 1), arcade.zf(ARCADE_MACHINE_Z + 1)), active: true });

    // Simple shiny coin prop, shared by the Obby's prize pile and Squishie Rain
    const rainCoinGeo = new THREE.CylinderGeometry(0.4, 0.4, 0.1, 14);
    const rainCoinMat = new THREE.MeshStandardMaterial({ color: 0xffd21f, metalness: 0.6, roughness: 0.3, emissive: 0x7a5a00, emissiveIntensity: 0.3 });
    // The coin stands on its edge (radius 0.4), so its resting height needs to
    // clear the ground by at least that much, or it looks half-buried.
    const COIN_FLOAT_Y = 0.52;

    // A lightweight, generic pool of collectible world coins: hover in place,
    // spin like a Sonic ring, and vanish with a chime the instant Margot runs
    // into one - no button press needed, just like the real thing.
    const worldCoins = [];
    function addWorldCoin(x, y, z, value) {
      const pivot = new THREE.Group();
      pivot.position.set(x, y, z);
      const m = new THREE.Mesh(rainCoinGeo, rainCoinMat);
      m.rotation.x = Math.PI / 2;
      m.castShadow = true;
      pivot.add(m);
      scene.add(pivot);
      const entry = { pivot, baseY: y, value: value || 5, collected: false, t: Math.random() * Math.PI * 2 };
      worldCoins.push(entry);
      return entry;
    }
    function updateWorldCoins(dt) {
      for (let i = 0; i < worldCoins.length; i++) {
        const c = worldCoins[i];
        if (c.collected) continue;
        c.t += dt;
        c.pivot.rotation.y += dt * 3.2;
        c.pivot.position.y = c.baseY + Math.sin(c.t * 2.4) * 0.1;
        const dist = Math.hypot(player.position.x - c.pivot.position.x, player.position.z - c.pivot.position.z);
        if (dist < 1.3 && Math.abs(player.position.y - c.baseY) < 2.4) {
          c.collected = true;
          c.pivot.visible = false;
          coins += c.value;
          renderHotbar();
          tone("triangle", 1400, 1900, 0.12, 0.08);
        }
      }
    }

    // ---- The Obby: a little jump course behind the Arcade, with a prize at the top ----
    // Shorter hops, bigger platforms, a gentler climb per step - easier to land
    // on cleanly than the original, tighter layout.
    const OBBY_PLATFORMS = [
      { x: 350, z: -13, w: 7, d: 7, h: 1.0 },
      { x: 353, z: -20, w: 6, d: 6, h: 2.0 },
      { x: 347, z: -27, w: 6, d: 6, h: 3.0 },
      { x: 353, z: -34, w: 6, d: 6, h: 4.0 },
      { x: 347, z: -41, w: 6, d: 6, h: 5.0 },
      { x: 350, z: -48, w: 8, d: 8, h: 6.0 }
    ];
    const OBBY_COLOURS = [0xff6fa8, 0xffd23f, 0x4fd2ff, 0x7cff6a, 0xb24fff, 0xffa94f];
    OBBY_PLATFORMS.forEach((p, i) => {
      addBox(p.w, 0.6, p.d, p.x, p.h - 0.3, p.z, M(OBBY_COLOURS[i % OBBY_COLOURS.length], 0.5), { castShadow: true });
      addBox(p.w, 0.08, p.d, p.x, p.h + 0.02, p.z, trimWhite, { castShadow: false });
      raisedAreas.push({ minX: p.x - p.w / 2, maxX: p.x + p.w / 2, minZ: p.z - p.d / 2, maxZ: p.z + p.d / 2, h: p.h });
    });
    const OBBY_TOP = OBBY_PLATFORMS[OBBY_PLATFORMS.length - 1];
    const obbySignPost = addBox(0.1, 3, 0.1, OBBY_TOP.x - 3, OBBY_TOP.h + 1.5, OBBY_TOP.z - 3, lampMetalMat, { solid: false, castShadow: false });
    makeSignBoard(["Obby"], 2.4, 0.7, "#ff2fb0", "#ffffff", 60, OBBY_TOP.x - 3, OBBY_TOP.h + 3, OBBY_TOP.z - 3, false);
    for (let i = 0; i < 6; i++) {
      addWorldCoin(OBBY_TOP.x + (i % 3 - 1) * 0.7, OBBY_TOP.h + COIN_FLOAT_Y, OBBY_TOP.z + (Math.floor(i / 3) - 0.5) * 0.7, 3);
    }
    const obbyGold = new THREE.MeshStandardMaterial({ color: 0xf7d060, metalness: 0.75, roughness: 0.25 });
    const obbyTrophyModel = new THREE.Group();
    (function () {
      const add = (geo, x, y, z) => {
        const m = new THREE.Mesh(geo, obbyGold);
        m.position.set(x, y, z);
        obbyTrophyModel.add(m);
        return m;
      };
      add(new THREE.BoxGeometry(0.34, 0.1, 0.34), 0, 0.05, 0);
      add(new THREE.CylinderGeometry(0.05, 0.08, 0.18, 10), 0, 0.19, 0);
      add(new THREE.CylinderGeometry(0.24, 0.1, 0.32, 16), 0, 0.44, 0);
      [-1, 1].forEach((s) => add(new THREE.TorusGeometry(0.1, 0.025, 6, 12), s * 0.26, 0.46, 0));
    })();
    obbyTrophyModel.scale.setScalar(1.8);
    obbyTrophyModel.position.set(OBBY_TOP.x, OBBY_TOP.h, OBBY_TOP.z);
    scene.add(obbyTrophyModel);
    let obbyCooldown = 0;
    function updateObby(dt) {
      if (obbyCooldown > 0) {
        obbyCooldown -= dt;
        return;
      }
      if (Math.hypot(player.position.x - OBBY_TOP.x, player.position.z - OBBY_TOP.z) < 2.6 && Math.abs(player.position.y - OBBY_TOP.h) < 1.2) {
        obbyCooldown = 6;
        if (!squishieBag.trophy) {
          addSquishie("trophy");
          renderBag();
          toast("🏆 You made it to the top! Golden Trophy squishie!", 3200);
        } else {
          coins += 30;
          renderHotbar();
          toast("🏆 Back at the top again! +30 coins", 2400);
        }
      }
    }

    // ------------------------------------------------------------------
    // The little Airstrip, out past Dotty's end of the neighbourhood, and
    // Margot's toy plane: press E to fly, WASD to steer and climb/descend,
    // Space to land wherever you are, or Autoland to fly home and touch
    // down on the strip by itself.
    // ------------------------------------------------------------------
    const AIRSTRIP = { x1: -100, x2: -45, z: -45, heading: Math.PI / 2 };
    const runwayMat = M(0x4a4a52, 0.9);
    const runwayStripeMat = M(0xf7d060, 0.4);
    addBox(AIRSTRIP.x2 - AIRSTRIP.x1 + 6, 0.05, 11, (AIRSTRIP.x1 + AIRSTRIP.x2) / 2, 0.03, AIRSTRIP.z, runwayMat, { castShadow: false });
    for (let sx = AIRSTRIP.x1 + 4; sx < AIRSTRIP.x2 - 2; sx += 7) {
      addBox(3, 0.06, 0.5, sx, 0.06, AIRSTRIP.z, runwayStripeMat, { castShadow: false });
    }
    addBox(3, 4, 3, AIRSTRIP.x1 - 6, 2, AIRSTRIP.z - 8, M(0xffffff, 0.6), { castShadow: true });
    addBox(3.6, 0.5, 3.6, AIRSTRIP.x1 - 6, 4.25, AIRSTRIP.z - 8, M(0xff4f9a, 0.4), { castShadow: true });
    makeSignBoard(["Airstrip"], 3.2, 0.8, "#4fd2ff", "#0b1014", 56, (AIRSTRIP.x1 + AIRSTRIP.x2) / 2, 3.2, AIRSTRIP.z - 6.5, false);

    const plane = new THREE.Group();
    const PLANE_SCALE = 1.3;
    plane.scale.setScalar(PLANE_SCALE);
    scene.add(plane);
    const planeBody = M(0xffd23f, 0.4);
    const planeTrim = M(0xff4f9a, 0.4);
    const planeGlass = M(0xcfe9ff, 0.2);
    const planeTyre = M(0x1a1a1d, 0.9);
    const planeProp = M(0x3a3a40, 0.4);
    function ppart(w, h, d, mat, x, y, z) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      plane.add(m);
      return m;
    }
    ppart(1.1, 1.1, 3.2, planeBody, 0, 1.0, 0);
    ppart(0.9, 0.7, 0.9, planeGlass, 0, 1.6, 0.6).castShadow = false;
    ppart(5.2, 0.18, 0.9, planeTrim, 0, 1.3, 0.1);
    ppart(1.6, 0.9, 0.12, planeTrim, 0, 1.6, -1.55);
    ppart(2.0, 0.12, 0.6, planeTrim, 0, 1.15, -1.5);
    const planeProps = new THREE.Group();
    planeProps.position.set(0, 1.0, 1.65);
    plane.add(planeProps);
    [0, Math.PI / 2].forEach((r) => {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.2, 0.04), planeProp);
      blade.rotation.z = r;
      planeProps.add(blade);
    });
    [-1.2, 1.2].forEach((wx) => {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.14, 14), planeTyre);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(wx, 0.22, 0.2);
      plane.add(wheel);
    });

    let flying = false;
    let planeSpeed = 0;
    let planeHeading = AIRSTRIP.heading;
    let planeAlt = 0;
    let planeBank = 0;
    let autolanding = false;
    let hasClimbed = false; // so taking off doesn't instantly "land" again before it's left the strip
    function resetPlane() {
      plane.position.set(AIRSTRIP.x1 + 8, 0, AIRSTRIP.z);
      planeHeading = AIRSTRIP.heading;
      planeSpeed = 0;
      planeAlt = 0;
      autolanding = false;
      hasClimbed = false;
    }
    resetPlane();

    const planeHudEl = document.getElementById("planeHud");
    const altValEl = document.getElementById("altVal");
    function startAutoland() {
      if (!flying) return;
      autolanding = true;
      toast("Autoland engaged - sit back!", 2000);
    }
    document.getElementById("autolandBtn").addEventListener("click", startAutoland);

    function nearPlane() {
      return !flying && Math.hypot(player.position.x - plane.position.x, player.position.z - plane.position.z) < 7;
    }

    function enterPlane() {
      flying = true;
      autolanding = false;
      hasClimbed = false;
      releaseControls();
      if (camDist < 9 && camDist >= 1.1) camDist = 14;
    }

    function exitPlane() {
      if (!flying) return;
      flying = false;
      autolanding = false;
      planeAlt = 0;
      plane.position.y = 0;
      const out = { x: plane.position.x - Math.sin(planeHeading) * 3, z: plane.position.z - Math.cos(planeHeading) * 3 };
      player.position.set(out.x, 0, out.z);
      velocity.set(0, 0, 0);
    }

    const PLANE_ALT_MAX = 45;
    function updatePlane(dt) {
      if (!flying) {
        planeHudEl.style.display = "none";
        return;
      }
      planeHudEl.style.display = "block";
      altValEl.textContent = Math.round(planeAlt * 3.3); // a friendlier "feet-ish" number for a kid, not literal metres

      if (autolanding) {
        const dx = (AIRSTRIP.x1 + 8) - plane.position.x;
        const dz = AIRSTRIP.z - plane.position.z;
        const distToStrip = Math.hypot(dx, dz);
        const targetHeading = Math.atan2(dx, dz);
        let diff = targetHeading - planeHeading;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        // Turn quickly toward the strip - this is autopilot, not a realistic
        // bank-and-turn, so it can correct fast enough not to circle the target.
        planeHeading += diff * Math.min(1, dt * 5);
        const cruiseSpeed = distToStrip > 18 ? 18 : 8; // slow right down on the final approach
        planeSpeed += (cruiseSpeed - planeSpeed) * Math.min(1, dt * 2);
        const wantAlt = distToStrip > 12 ? Math.min(PLANE_ALT_MAX, Math.max(planeAlt, 8)) : 0;
        planeAlt += (wantAlt - planeAlt) * Math.min(1, dt * 1.4);
        if (distToStrip < 5 && planeAlt < 1.5) {
          flying = false;
          autolanding = false;
          planeAlt = 0;
          planeSpeed = 0;
          plane.position.set(AIRSTRIP.x1 + 8, 0, AIRSTRIP.z);
          planeHeading = AIRSTRIP.heading;
          player.position.set(AIRSTRIP.x1 + 5, 0, AIRSTRIP.z - 3);
          velocity.set(0, 0, 0);
          toast("Nice and smooth landing - welcome back!", 2600);
          return;
        }
      } else {
        // Simple, direct controls: Up/Down climb or descend, and Left/Right
        // actually move the plane that way (strafing sideways), rather than
        // steering by banking into a slow realistic turn. The nose keeps
        // pointing the way it took off; banking is just visual feedback.
        let strafe = 0, climb = 0;
        if (keys["KeyA"] || keys["ArrowLeft"] || pad.moveX < -0.2) strafe -= 1;
        if (keys["KeyD"] || keys["ArrowRight"] || pad.moveX > 0.2) strafe += 1;
        if (keys["KeyW"] || keys["ArrowUp"] || pad.moveY < -0.2) climb += 1;
        if (keys["KeyS"] || keys["ArrowDown"] || pad.moveY > 0.2) climb -= 1;
        planeBank += (strafe - planeBank) * Math.min(1, dt * 4);
        planeAlt = Math.max(0, Math.min(PLANE_ALT_MAX, planeAlt + climb * 9 * dt));
        planeSpeed = running ? 34 : 22;
        if (planeAlt > 3) hasClimbed = true;

        const fwdX = Math.sin(planeHeading), fwdZ = Math.cos(planeHeading);
        const rightX = Math.cos(planeHeading), rightZ = -Math.sin(planeHeading);
        const lateralSpeed = 18;
        plane.position.x += fwdX * planeSpeed * dt + rightX * strafe * lateralSpeed * dt;
        plane.position.z += fwdZ * planeSpeed * dt + rightZ * strafe * lateralSpeed * dt;
      }

      if (autolanding) {
        const fx = Math.sin(planeHeading), fz = Math.cos(planeHeading);
        plane.position.x += fx * planeSpeed * dt;
        plane.position.z += fz * planeSpeed * dt;
      }
      plane.position.x = Math.max(BOUNDS.minX + 4, Math.min(BOUNDS.maxX - 4, plane.position.x));
      plane.position.z = Math.max(BOUNDS.minZ + 4, Math.min(BOUNDS.maxZ - 4, plane.position.z));
      plane.position.y = planeAlt;
      plane.rotation.y = planeHeading;
      plane.rotation.z = -planeBank * 0.5;
      planeProps.rotation.z += dt * (10 + planeSpeed);

      player.position.set(plane.position.x, planeAlt + 0.9, plane.position.z);
      player.rotation.y = planeHeading;
      velocity.set(0, 0, 0);
      onGround = true;

      // Flying in low, slow and lined up with the strip lands it automatically too,
      // so Autoland is a convenience, not the only way down. Gated on having
      // actually climbed first, so taking off from the strip doesn't instantly
      // "land" again before you've left the ground.
      if (!autolanding && hasClimbed && planeAlt < 1.3) {
        const onStrip = plane.position.x > AIRSTRIP.x1 - 6 && plane.position.x < AIRSTRIP.x2 + 6 && Math.abs(plane.position.z - AIRSTRIP.z) < 8;
        if (onStrip && planeSpeed < 24) {
          flying = false;
          planeAlt = 0;
          planeSpeed = 0;
          plane.position.y = 0;
          player.position.set(plane.position.x, 0, plane.position.z - 2);
          velocity.set(0, 0, 0);
          toast("Touchdown!", 2000);
        }
      }
    }

    // ---- Concert hall (open every day) ----
    const HALL_X = 210;
    const hall = makeBuilding(HALL_X, true, {
      W: 36, D: 22, doorW: 4, name: "Concert Hall", wall: M(0x3a2a5c), trim: M(0xf7d060, 0.4), floor: ["#2a2140", "#3a2f58"],
      sign: "CONCERT HALL", signW: 12, signBg: "#3a2a5c", signFg: "#f7d060"
    });
    // A framed picture and a long run of fairy lights near the entrance,
    // in the hall's own gold trim colour.
    addFramedPicture(hall.X - 12, 3.3, hall.zf(hall.D - 0.08), 0xf7d060);
    addFairyLights(hall.X, 4.6, hall.zf(0.3), hall.W - 6, "x", 0xffd98a);
    const stageArea = { minX: HALL_X - 15, maxX: HALL_X + 15, minZ: hall.zf(15), maxZ: hall.zf(22), h: 0.9 };
    raisedAreas.push(stageArea);
    hall.box(30, 0.7, 7, 0, 0.55, 18.5, M(0x5a3a1e, 0.6), { castShadow: false });
    hall.box(32, 5, 0.3, 0, 3.0, 21.6, M(0xb0203a, 0.8), { castShadow: false });
    [-13, -6.5, 0, 6.5, 13].forEach((lx, i) => {
      hall.box(0.8, 0.5, 0.8, lx, 5.3, 15.5, M([0xff5fa2, 0xffd84d, 0x8fd3ff, 0x7fe0a0, 0xc9a8f0][i], 0.3), { castShadow: false }).material.emissive = new THREE.Color([0xff5fa2, 0xffd84d, 0x8fd3ff, 0x7fe0a0, 0xc9a8f0][i]);
    });
    hall.box(0.08, 2.4, 0.08, 0, 2.1, 16.6, metalMat);
    hall.box(0.22, 0.3, 0.22, 0, 3.35, 16.6, darkScreen);
    [-12, 12].forEach((lx) => hall.box(2, 3, 1.6, lx, 2.4, 20, darkScreen, { castShadow: false }));
    const MIC_SPOT = { x: HALL_X, z: hall.zf(17.6) };
    const hallDoorMat = M(0xf7d060, 0.4);
    const hallDoor = addBox(4, 4.1, 0.25, HALL_X, 2.25, hall.zf(0), hallDoorMat, { castShadow: false });
    const hallDoorCollider = { minX: HALL_X - 2.1, maxX: HALL_X + 2.1, minY: 0, maxY: 4.4, minZ: hall.zf(0) - 0.4, maxZ: hall.zf(0) + 0.4, active: true };
    colliders.push(hallDoorCollider);

    // The crowd: lots of little fans who bounce along
    const FAN_COUNT = 54;
    const fanBody = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.34, 0.42, 1.5, 10), new THREE.MeshStandardMaterial({ roughness: 0.8 }), FAN_COUNT);
    const fanHead = new THREE.InstancedMesh(new THREE.SphereGeometry(0.4, 12, 10), new THREE.MeshStandardMaterial({ roughness: 0.6 }), FAN_COUNT);
    const fans = [];
    (function () {
      const shirt = [0xff4f9a, 0x8fd3ff, 0xffd84d, 0x9fe0c6, 0xc9a8f0, 0xff9a3c, 0xf8f6f3, 0xe23b4e];
      const skin = [0xf2d2bf, 0xd9a98b, 0xa8734d, 0x8a5a3c, 0xe8bfa0];
      const col = new THREE.Color();
      let seed = 5;
      const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      for (let i = 0; i < FAN_COUNT; i++) {
        const row = Math.floor(i / 9), c = i % 9;
        fans.push({ x: HALL_X - 13 + c * 3.2 + (rnd() - 0.5) * 1.2, z: hall.zf(3.2 + row * 1.8 + (rnd() - 0.5) * 0.5), ph: rnd() * 6.28, sp: 5 + rnd() * 3 });
        fanBody.setColorAt(i, col.setHex(shirt[Math.floor(rnd() * shirt.length)]));
        fanHead.setColorAt(i, col.setHex(skin[Math.floor(rnd() * skin.length)]));
      }
      fanBody.frustumCulled = false;
      fanHead.frustumCulled = false;
      scene.add(fanBody);
      scene.add(fanHead);
    })();
    const _fm = new THREE.Matrix4();
    function updateFans(level) {
      for (let i = 0; i < FAN_COUNT; i++) {
        const f = fans[i];
        const hop = Math.abs(Math.sin(dogTime * f.sp + f.ph)) * (0.08 + level * 1.1);
        _fm.makeTranslation(f.x, 0.95 + hop, f.z);
        fanBody.setMatrixAt(i, _fm);
        _fm.makeTranslation(f.x, 2.05 + hop, f.z);
        fanHead.setMatrixAt(i, _fm);
      }
      fanBody.instanceMatrix.needsUpdate = true;
      fanHead.instanceMatrix.needsUpdate = true;
    }
    updateFans(0);

    // ---- Dance studio ----
    const studio = makeBuilding(108, true, {
      W: 22, D: 16, name: "Dance Studio", wall: M(0xffd6ea), trim: M(0xc9a8f0), floor: ["#e8c9a0", "#f1d8b4"],
      awning: ["#c9a8f0", "#ffffff"], sign: "Dance Studio", signBg: "#c9a8f0", signFg: "#ffffff"
    });
    studio.box(20, 4, 0.12, 0, 2.6, 15.7, new THREE.MeshStandardMaterial({ color: 0xcfe9ff, metalness: 0.7, roughness: 0.15 }), { castShadow: false });
    studio.box(20, 0.1, 0.14, 0, 1.7, 15.4, metalMat, { castShadow: false });
    const DANCE_SPOT = { x: 108, z: studio.zf(8) };
    (function () {
      const spot = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 0.04, 28), new THREE.MeshStandardMaterial({ color: 0xff5fa2, emissive: 0xff5fa2, emissiveIntensity: 0.5 }));
      spot.position.set(DANCE_SPOT.x, 0.23, DANCE_SPOT.z);
      scene.add(spot);
    })();
    [-9, 9].forEach((lx) => studio.box(1.4, 2.6, 1.2, lx, 1.5, 1.4, darkScreen, { solid: true }));

    // ---- Trees, a little park, birds and squirrels ----
    const trees = [];
    function plantTree(x, z) {
      addTree(x, z);
      trees.push({ x, z });
    }
    [[27, 3], [89, 1], [137, 3], [185, 1], [243, 3], [294, 1], [394, 1], [450, -22], [-78, 3],
     [19, 60], [63, 65], [100, 60], [142, 65], [226, 85], [-21, 65], [-71, 60],
     [350, 58], [372, 76], [394, 56], [412, 85], [430, 65], [362, 90],
     [63, -28], [125, -32], [204, -28], [280, -32], [370, -28],
     [-100, 20], [-100, -20], [160, 30], [320, -30], [460, 20], [460, -20], [60, 70], [250, 70]].forEach(([tx, tz]) => plantTree(tx, tz));
    // Park pond and bench
    (function () {
      const pond = new THREE.Mesh(new THREE.CylinderGeometry(5, 5, 0.06, 32), new THREE.MeshStandardMaterial({ color: 0x6fc3e8, roughness: 0.15, metalness: 0.2 }));
      pond.position.set(222, 0.04, 44);
      pond.scale.z = 0.7;
      scene.add(pond);
      addBox(3, 0.15, 0.9, 212, 0.8, 40, cafeTrim, { solid: true });
      addBox(3, 0.8, 0.12, 212, 1.3, 40.4, cafeTrim);
      addBox(0.2, 0.8, 0.8, 210.7, 0.4, 40, lampMetalMat);
      addBox(0.2, 0.8, 0.8, 213.3, 0.4, 40, lampMetalMat);
    })();

    const birds = [];
    (function () {
      const bodyGeo = new THREE.SphereGeometry(0.3, 10, 8);
      const wingGeo = new THREE.BoxGeometry(0.9, 0.04, 0.4);
      wingGeo.translate(0.45, 0, 0);
      const cols = [0x4f79b8, 0xe23b4e, 0x3a3a44, 0xffd84d, 0x2aa6a6, 0xf8f6f3, 0x8e5bd6, 0x3a3a44];
      for (let i = 0; i < 8; i++) {
        const g = new THREE.Group();
        const mat = M(cols[i]);
        const body = new THREE.Mesh(bodyGeo, mat);
        body.scale.set(0.7, 0.7, 1.5);
        g.add(body);
        const beak = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.25, 6), M(0xff9a3c));
        beak.rotation.x = Math.PI / 2;
        beak.position.z = 0.55;
        g.add(beak);
        const wl = new THREE.Mesh(wingGeo, mat);
        const wr = new THREE.Mesh(wingGeo, mat);
        wr.scale.x = -1;
        g.add(wl);
        g.add(wr);
        scene.add(g);
        birds.push({ g, wl, wr, cx: -30 + i * 38, cz: 6 + (i % 3) * 14, r: 9 + (i % 4) * 4, h: 9 + (i % 3) * 2.5, sp: 0.5 + (i % 5) * 0.09, ph: i * 1.7 });
      }
    })();
    const squirrels = [];
    (function () {
      const fur = M(0xa5622f, 0.9), belly = M(0xf1d8b4, 0.9);
      for (let i = 0; i < 9; i++) {
        const tr = trees[(i * 3) % trees.length];
        const g = new THREE.Group();
        const body = new THREE.Mesh(sqBall, fur);
        body.scale.set(0.34, 0.5, 0.34);
        g.add(body);
        const tum = new THREE.Mesh(sqBall, belly);
        tum.scale.set(0.24, 0.36, 0.14);
        tum.position.set(0, -0.02, 0.12);
        g.add(tum);
        const hd = new THREE.Mesh(sqBall, fur);
        hd.scale.set(0.3, 0.28, 0.3);
        hd.position.set(0, 0.34, 0.06);
        g.add(hd);
        const tail = new THREE.Mesh(sqBall, fur);
        tail.scale.set(0.26, 0.7, 0.3);
        tail.position.set(0, 0.16, -0.28);
        tail.rotation.x = -0.5;
        g.add(tail);
        [-1, 1].forEach((s) => {
          const ear = new THREE.Mesh(sqBall, fur);
          ear.scale.set(0.08, 0.12, 0.06);
          ear.position.set(s * 0.09, 0.5, 0.04);
          g.add(ear);
          const eye = new THREE.Mesh(sqBall, dogBlack);
          eye.scale.set(0.05, 0.05, 0.04);
          eye.position.set(s * 0.07, 0.37, 0.2);
          g.add(eye);
        });
        scene.add(g);
        squirrels.push({ g, tr, ph: i * 2.1, sp: 0.5 + (i % 4) * 0.15 });
      }
    })();
    function updateWildlife(dt) {
      for (let i = 0; i < birds.length; i++) {
        const b = birds[i];
        const a = dogTime * b.sp + b.ph;
        b.g.position.set(b.cx + Math.cos(a) * b.r, b.h + Math.sin(a * 2.3) * 0.8, b.cz + Math.sin(a) * b.r);
        b.g.rotation.y = -a;
        const flap = Math.sin(dogTime * 11 + b.ph) * 0.7;
        b.wl.rotation.z = flap;
        b.wr.rotation.z = -flap;
      }
      for (let i = 0; i < squirrels.length; i++) {
        const s = squirrels[i];
        const a = dogTime * s.sp + s.ph;
        const y = 1.6 + Math.sin(a * 1.3) * 1.1;
        s.g.position.set(s.tr.x + Math.sin(a) * 0.62, y, s.tr.z + Math.cos(a) * 0.62);
        s.g.rotation.y = a;
      }
    }

    // ---- Fence and gates round the whole town ----
    (function () {
      const fenceMat = M(0xfdfbf7, 0.6);
      const gateMat = M(0x3a3a44, 0.5);
      const b = BOUNDS;
      const rail = (x1, z1, x2, z2) => {
        const len = Math.hypot(x2 - x1, z2 - z1) + 0.3;
        const alongX = Math.abs(x2 - x1) > Math.abs(z2 - z1);
        [0.8, 1.7].forEach((y) => addBox(alongX ? len : 0.16, 0.16, alongX ? 0.16 : len, (x1 + x2) / 2, y, (z1 + z2) / 2, fenceMat, { castShadow: false }));
        const n = Math.round(len / 6);
        for (let i = 0; i <= n; i++) {
          addBox(0.3, 2.2, 0.3, x1 + ((x2 - x1) * i) / n, 1.1, z1 + ((z2 - z1) * i) / n, fenceMat);
        }
        colliders.push({
          minX: Math.min(x1, x2) - 0.4, maxX: Math.max(x1, x2) + 0.4, minY: 0, maxY: 8,
          minZ: Math.min(z1, z2) - 0.4, maxZ: Math.max(z1, z2) + 0.4, active: true
        });
      };
      rail(b.minX, b.minZ, b.maxX, b.minZ);
      rail(b.minX, b.maxZ, b.maxX, b.maxZ);
      rail(b.minX, b.minZ, b.minX, b.maxZ);
      rail(b.maxX, b.minZ, b.maxX, b.maxZ);
      // Tall closed gates where the road meets the fence
      [b.minX, b.maxX].forEach((gx) => {
        addBox(0.7, 4.2, 0.7, gx, 2.1, 13.2, gateMat);
        addBox(0.7, 4.2, 0.7, gx, 2.1, 24.8, gateMat);
        addBox(0.3, 0.3, 11.6, gx, 3.3, 19, gateMat);
        addBox(0.3, 0.3, 11.6, gx, 0.6, 19, gateMat);
        for (let z = 14; z <= 24; z += 1) addBox(0.14, 2.9, 0.14, gx, 1.95, z, gateMat, { castShadow: false });
      });
    })();

    // ==================================================================
    // The Creepy House: scary dolls, ghosts and spooky noises
    // ==================================================================
    const CREEPY_X = -100;
    const creepy = makeBuilding(CREEPY_X, true, {
      W: 16, D: 14, name: "Creepy House", wall: M(0x4a4458, 0.9), trim: M(0x1c1b20), floor: ["#2e2a35", "#3a3542"],
      pitch: M(0x1f1c26, 0.8), sign: "KEEP OUT", signBg: "#1c1b20", signFg: "#b5ff6a"
    });
    buildings[buildings.length - 1].spooky = true;
    const spookSpots = [];
    const creepyDolls = [];
    const ghosts = [];
    let jackDoll = null;
    let rockingChair = null;
    (function () {
      const X = CREEPY_X, zf = creepy.zf;
      const plank = M(0x5a4632, 0.9), stone = M(0x8d8f98, 0.9), dark = M(0x241f2b, 0.9);
      // Boarded-up windows, gravestones, a dead tree and glowing pumpkins outside
      [-1, 1].forEach((s) => {
        [-0.5, 0.45].forEach((oy, i) => {
          const b = addBox(4.4, 0.35, 0.12, X + s * 4.9, 3.0 + oy, zf(-0.36), plank, { castShadow: false });
          b.rotation.z = (i ? -1 : 1) * 0.16 * s;
        });
      });
      [[-6.2, -3.4], [-4.2, -2.2], [4.6, -3.2], [6.4, -2.0]].forEach(([lx, lz], i) => {
        const g = addBox(1.0, 1.4, 0.3, X + lx, 0.7, zf(lz), stone, { solid: true });
        g.rotation.z = (i % 2 ? 1 : -1) * 0.08;
        const top = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.3, 16, 1, false, 0, Math.PI), stone);
        top.rotation.x = Math.PI / 2;
        top.rotation.z = Math.PI / 2;
        top.position.set(X + lx, 1.4, zf(lz));
        scene.add(top);
      });
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.45, 4.6, 8), dark);
      trunk.position.set(X - 6.6, 2.3, zf(-5.2));
      trunk.rotation.z = 0.1;
      scene.add(trunk);
      [[0.9, 3.6, 0.9, 2.2], [-0.8, 4.1, -0.7, 1.9], [0.3, 4.9, 0.4, 1.4], [-0.6, 3.0, -1.1, 1.5]].forEach(([ox, oy, rz, len]) => {
        const br = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.14, len, 6), dark);
        br.position.set(X - 6.6 + ox, oy, zf(-5.2));
        br.rotation.z = rz;
        scene.add(br);
      });
      colliders.push({ minX: X - 7.0, maxX: X - 6.2, minY: 0, maxY: 4, minZ: zf(-5.2) - 0.4, maxZ: zf(-5.2) + 0.4, active: true });
      const pumpkinMat = new THREE.MeshStandardMaterial({ color: 0xff8a1f, emissive: 0xff6a00, emissiveIntensity: 0.6, roughness: 0.7 });
      [-2.4, 2.4].forEach((lx) => {
        const pk = new THREE.Mesh(sqBall, pumpkinMat);
        pk.scale.set(0.9, 0.7, 0.9);
        pk.position.set(X + lx, 0.35, zf(-1.2));
        scene.add(pk);
        [-0.13, 0.13].forEach((ex) => {
          const eye = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.12, 3), dogBlack);
          eye.position.set(X + lx + ex, 0.45, zf(-1.2) - 0.43);
          scene.add(eye);
        });
      });

      // Inside: dusty furniture
      creepy.box(1.2, 3.4, 2.6, -7.2, 1.9, 4, dark, { solid: true });            // wardrobe
      creepy.box(6, 0.12, 1.0, 0, 2.2, 13.3, plank, { castShadow: false });      // doll shelf on the back wall
      creepy.box(3.2, 0.9, 1.6, 5.6, 0.65, 11.5, dark, { solid: true });         // old chest
      creepy.box(2.2, 1.3, 1.2, -5.4, 0.85, 12.8, plank, { solid: true });       // table
      [[-5.9, 1.6, 12.8], [-4.9, 1.6, 12.8], [5.6, 1.2, 11.5]].forEach(([lx, y, lz]) => {
        const candle = creepy.box(0.12, 0.4, 0.12, lx, y + 0.2, lz, trimWhite, { castShadow: false });
        const flame = new THREE.Mesh(sqBall, new THREE.MeshStandardMaterial({ color: 0xffd27d, emissive: 0xffb347, emissiveIntensity: 2 }));
        flame.scale.set(0.12, 0.2, 0.12);
        flame.position.set(candle.position.x, y + 0.5, candle.position.z);
        scene.add(flame);
      });
      // A rocking chair that rocks all by itself
      rockingChair = new THREE.Group();
      [[1.1, 0.12, 1.1, 0, 0.9, 0], [1.1, 1.5, 0.12, 0, 1.6, -0.5], [0.12, 0.9, 0.12, -0.5, 0.45, 0.45], [0.12, 0.9, 0.12, 0.5, 0.45, 0.45],
       [0.12, 0.12, 1.7, -0.5, 0.06, 0], [0.12, 0.12, 1.7, 0.5, 0.06, 0]].forEach(([w, h, d, x, y, z]) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), plank);
        m.position.set(x, y, z);
        m.castShadow = true;
        rockingChair.add(m);
      });
      rockingChair.position.set(X + 3.2, 0.2, zf(5.5));
      rockingChair.rotation.y = -2.2;
      scene.add(rockingChair);

      // Scary dolls: pale faces, hollow eyes, heads that turn to watch you
      const face = M(0xefe6da, 0.5), hairMat = M(0x1a1414, 0.8);
      function makeDoll(dressHex, lx, y, lz) {
        const g = new THREE.Group();
        const dress = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.9, 14), M(dressHex, 0.9));
        dress.position.y = 0.45;
        dress.castShadow = true;
        g.add(dress);
        [-1, 1].forEach((s) => {
          const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.5, 6), face);
          arm.position.set(s * 0.3, 0.6, 0.05);
          arm.rotation.z = s * 0.7;
          g.add(arm);
        });
        const head = new THREE.Group();
        head.position.y = 1.1;
        const skull = new THREE.Mesh(sqBall, face);
        skull.scale.set(0.62, 0.62, 0.6);
        head.add(skull);
        const hair = new THREE.Mesh(sqBall, hairMat);
        hair.scale.set(0.68, 0.66, 0.5);
        hair.position.set(0, 0.04, -0.1);
        head.add(hair);
        const eyeMat = new THREE.MeshStandardMaterial({ color: 0x0a0808, emissive: 0xff1a1a, emissiveIntensity: 0, roughness: 0.3 });
        [-1, 1].forEach((s) => {
          const eye = new THREE.Mesh(sqBall, eyeMat);
          eye.scale.set(0.14, 0.17, 0.08);
          eye.position.set(s * 0.12, 0.03, 0.27);
          head.add(eye);
          const cheek = new THREE.Mesh(sqBall, M(0xd97b7b));
          cheek.scale.set(0.09, 0.07, 0.04);
          cheek.position.set(s * 0.2, -0.09, 0.25);
          head.add(cheek);
        });
        const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.025, 0.03), dogBlack);
        mouth.position.set(0, -0.15, 0.28);
        head.add(mouth);
        g.add(head);
        g.position.set(X + lx, y, zf(lz));
        g.rotation.y = Math.PI;
        scene.add(g);
        const d = { g, head, eyeMat, near: false };
        creepyDolls.push(d);
        return d;
      }
      [[0xb9a0a8, -2.4], [0x8fa3b0, -1.2], [0xd8cfc0, 0], [0x9a8fb0, 1.2], [0xa9b89a, 2.4]].forEach(([c, lx]) => makeDoll(c, lx, 2.26, 13.3));
      makeDoll(0xb9a0a8, 5.6, 1.1, 11.5);
      makeDoll(0xd8cfc0, -6.2, 0.2, 9.6).g.scale.setScalar(1.6);
      // Jack-in-the-box doll that pops up when you walk past
      creepy.box(1.1, 1.1, 1.1, -2.6, 0.75, 7.2, M(0x7a2a3a, 0.8), { solid: true });
      jackDoll = makeDoll(0xb0203a, -2.6, 0.2, 7.2);
      jackDoll.baseY = 0.2;
      jackDoll.pop = 0;

      // Ghosts
      const ghostGeo = (function () {
        const pts = [];
        for (let i = 0; i <= 14; i++) {
          const tt = i / 14;
          pts.push(new THREE.Vector2(tt < 0.35 ? Math.sin((tt / 0.35) * Math.PI / 2) * 0.62 : 0.62 + (tt - 0.35) * 0.35, 1.9 - tt * 1.9));
        }
        const geo = new THREE.LatheGeometry(pts, 24);
        const p = geo.attributes.position;
        for (let i = 0; i < p.count; i++) {
          const y = p.getY(i);
          if (y < 0.5) {
            const a = Math.atan2(p.getX(i), p.getZ(i));
            p.setY(i, y + Math.sin(a * 6) * 0.14 * (0.5 - y) * 2);
          }
        }
        geo.computeVertexNormals();
        return geo;
      })();
      for (let i = 0; i < 3; i++) {
        const mat = new THREE.MeshStandardMaterial({ color: 0xf4fbff, emissive: 0x9fd8ff, emissiveIntensity: 0.55, transparent: true, opacity: 0.78, side: THREE.DoubleSide, depthWrite: false });
        const g = new THREE.Group();
        g.add(new THREE.Mesh(ghostGeo, mat));
        [[-0.2, 1.45, 0.1], [0.2, 1.45, 0.1], [0, 1.12, 0.16]].forEach(([ex, ey, es], k) => {
          const hole = new THREE.Mesh(sqBall, dogBlack);
          hole.scale.set(es * 1.4, k === 2 ? 0.34 : 0.22, 0.06);
          hole.position.set(ex, ey, 0.56);
          g.add(hole);
        });
        scene.add(g);
        ghosts.push({ g, mat, x: X - 4 + i * 4, z: zf(4 + i * 3.5), tx: X, tz: zf(7), ph: i * 2.1, state: "roam", timer: 0, vis: 1 });
      }
    })();

    // ---- Spooky sounds, made with the browser's own synthesiser ----
    let audioCtx = null;
    let soundsOn = true;
    let droneGain = null;
    try {
      soundsOn = localStorage.getItem("neighbourhoodSounds") !== "off";
    } catch (err) {}
    function audio() {
      if (!soundsOn) return null;
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      if (!audioCtx) audioCtx = new Ctx();
      if (audioCtx.state === "suspended") audioCtx.resume();
      return audioCtx;
    }
    function tone(type, f0, f1, dur, vol, delay) {
      const ac = audio();
      if (!ac) return;
      const t0 = ac.currentTime + (delay || 0);
      const o = ac.createOscillator();
      const g = ac.createGain();
      o.type = type;
      o.frequency.setValueAtTime(f0, t0);
      o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(vol, t0 + Math.min(0.08, dur * 0.3));
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g);
      g.connect(ac.destination);
      o.start(t0);
      o.stop(t0 + dur + 0.05);
    }
    function soundWail() {          // "Oooo-OOOO-oooo"
      tone("sine", 280, 520, 0.9, 0.22);
      tone("sine", 520, 240, 1.1, 0.22, 0.85);
      tone("triangle", 285, 528, 0.9, 0.08);
      tone("triangle", 528, 244, 1.1, 0.08, 0.85);
    }
    function soundBoo() {           // sudden swoop
      tone("sawtooth", 700, 70, 0.55, 0.3);
      tone("square", 180, 40, 0.5, 0.16);
    }
    function soundCreak() {
      tone("sawtooth", 90, 140, 0.35, 0.09);
      tone("sawtooth", 150, 80, 0.4, 0.07, 0.3);
    }
    function soundGiggle() {        // tinny doll laugh
      [0, 0.12, 0.24, 0.36, 0.5].forEach((d, i) => tone("square", 900 + (i % 2) * 260, 760 + (i % 2) * 200, 0.1, 0.06, d));
    }
    function setDrone(on) {
      const ac = on ? audio() : audioCtx;
      if (!ac) return;
      if (on && !droneGain) {
        droneGain = ac.createGain();
        droneGain.gain.value = 0.0001;
        droneGain.connect(ac.destination);
        [52, 55.5, 78].forEach((f) => {
          const o = ac.createOscillator();
          o.type = "sine";
          o.frequency.value = f;
          o.connect(droneGain);
          o.start();
        });
      }
      if (droneGain) droneGain.gain.setTargetAtTime(on && soundsOn ? 0.12 : 0.0001, ac.currentTime, 0.4);
    }
    function setSounds(on) {
      soundsOn = on;
      document.getElementById("soundBtn").textContent = "Spooky sounds: " + (on ? "On" : "Off");
      if (!on) setDrone(false);
      try {
        localStorage.setItem("neighbourhoodSounds", on ? "on" : "off");
      } catch (err) {}
    }
    document.getElementById("soundBtn").addEventListener("click", () => setSounds(!soundsOn));
    setSounds(soundsOn);

    let inCreepy = false;
    let creepyNoise = 3;
    function screenFlash() {
      fadeEl.style.transition = "opacity 0.06s";
      fadeEl.style.opacity = "0.5";
      setTimeout(() => {
        fadeEl.style.opacity = "0";
        setTimeout(() => (fadeEl.style.transition = ""), 200);
      }, 130);
    }
    function updateSpooky(dt) {
      const P = player.position;
      const zf = creepy.zf;
      const inside = P.x > CREEPY_X - 8 && P.x < CREEPY_X + 8 && P.z > zf(0) && P.z < zf(14);
      const nearby = Math.hypot(P.x - CREEPY_X, P.z - zf(7)) < 34;
      if (inside !== inCreepy) {
        inCreepy = inside;
        setDrone(inside);
        if (inside) {
          margotSay("It's so creepy in here...", 3.5);
          npcs.forEach((n) => {
            if (n.following) setTimeout(() => npcSay(n, n === stella ? "I'm not scared. You're scared." : "Margot, I don't like it in here!", 4), 1500);
          });
          if (dogDistance() < 10) setTimeout(() => say("winnie", dog, 2.3, "Winnie", "Whimper...", 3), 900);
        }
      }
      if (!nearby) return;
      // Dolls: heads follow you, eyes glow red and they giggle when you get close
      for (let i = 0; i < creepyDolls.length; i++) {
        const d = creepyDolls[i];
        const dx = P.x - d.g.position.x, dz = P.z - d.g.position.z;
        const dist = Math.hypot(dx, dz);
        let want = Math.atan2(dx, dz) - d.g.rotation.y;
        while (want > Math.PI) want -= Math.PI * 2;
        while (want < -Math.PI) want += Math.PI * 2;
        d.head.rotation.y += (want - d.head.rotation.y) * Math.min(1, dt * (inside ? 2.5 : 0.5));
        const close = inside && dist < 4.2;
        d.eyeMat.emissiveIntensity += ((close ? 2.2 : 0) - d.eyeMat.emissiveIntensity) * Math.min(1, dt * 5);
        if (close && !d.near && d !== jackDoll) soundGiggle();
        d.near = close;
      }
      // Jack-in-the-box
      const jd = Math.hypot(P.x - jackDoll.g.position.x, P.z - jackDoll.g.position.z);
      const popWant = inside && jd < 3.4 ? 1 : 0;
      if (popWant && jackDoll.pop < 0.05) {
        soundBoo();
        screenFlash();
        margotSay("Aaah!", 2);
      }
      jackDoll.pop += (popWant - jackDoll.pop) * Math.min(1, dt * (popWant ? 14 : 2));
      jackDoll.g.position.y = jackDoll.baseY + jackDoll.pop * 1.5;
      rockingChair.rotation.x = Math.sin(dogTime * 1.6) * 0.16;
      // Ghosts: drift about, then rush at you with a BOO
      for (let i = 0; i < ghosts.length; i++) {
        const gh = ghosts[i];
        gh.timer -= dt;
        const dx = P.x - gh.x, dz = P.z - gh.z;
        const dist = Math.hypot(dx, dz);
        if (gh.state === "roam") {
          if (Math.hypot(gh.tx - gh.x, gh.tz - gh.z) < 0.5 || gh.timer <= 0) {
            gh.tx = CREEPY_X - 6 + Math.random() * 12;
            gh.tz = zf(2 + Math.random() * 10.5);
            gh.timer = 6;
          }
          const mx = gh.tx - gh.x, mz = gh.tz - gh.z, ml = Math.hypot(mx, mz) || 1;
          gh.x += (mx / ml) * 2.2 * dt;
          gh.z += (mz / ml) * 2.2 * dt;
          gh.vis += (1 - gh.vis) * Math.min(1, dt * 2);
          if (inside && dist < 5 && gh.vis > 0.8) {
            gh.state = "spook";
            gh.timer = 1.1;
            soundWail();
          }
        } else if (gh.state === "spook") {
          gh.x += (dx / (dist || 1)) * 9 * dt;
          gh.z += (dz / (dist || 1)) * 9 * dt;
          if (dist < 1.3 || gh.timer <= 0) {
            soundBoo();
            screenFlash();
            say("ghost" + i, gh.g, 2.4, "Ghost", "BOO!", 1.6);
            if (i === 0) margotSay("Eek! A ghost!", 2.5);
            gh.state = "gone";
            gh.timer = 4 + Math.random() * 4;
          }
        } else {
          gh.vis += (0 - gh.vis) * Math.min(1, dt * 6);
          if (gh.timer <= 0) {
            gh.x = CREEPY_X - 6 + Math.random() * 12;
            gh.z = zf(9 + Math.random() * 4);
            gh.state = "roam";
            gh.timer = 0;
          }
        }
        gh.g.position.set(gh.x, 0.5 + Math.sin(dogTime * 2 + gh.ph) * 0.3, gh.z);
        gh.g.rotation.y = Math.atan2(dx, dz);
        gh.g.rotation.z = Math.sin(dogTime * 1.3 + gh.ph) * 0.12;
        gh.mat.opacity = 0.78 * gh.vis;
        gh.g.visible = gh.vis > 0.03;
      }
      // Random creaks and distant wails while you are inside
      if (inside) {
        creepyNoise -= dt;
        if (creepyNoise <= 0) {
          creepyNoise = 4 + Math.random() * 5;
          if (Math.random() < 0.6) soundCreak();
          else soundWail();
        }
      }
    }

    // ---- The new neighbours ----
    coco.counter = true;
    dyer.counter = true;
    const dotty = makeNPC("dotty", "Dotty", {
      skin: "#f1cdb5", top: 0xfff1dc, skirt: 0xe23b4e, lips: "#d27a82",
      hair: 0xb5651d, hairDeep: 0x8a4513, hairFront: 0xd98a3a, hairFront2: 0xc97a2c
    }, -87.4, 0, 9.3, 0, "#ffb3b3");
    const poppy = makeNPC("poppy", "Poppy", {
      skin: "#e8bfa0", top: 0xe23b4e, skirt: 0x2e9e6b, lips: "#c9636d",
      hair: 0xd9b56a, hairDeep: 0xb89247, hairFront: 0xf3dfa8, hairFront2: 0xe8cf90
    }, 62.6, 0, 9.3, 0, "#b9e6b0");
    const freya = makeNPC("freya", "Freya", {
      skin: "#d9a98b", top: 0x4f79b8, skirt: 0x1c1b20, lips: "#c56f78",
      hair: 0x6b4423, hairDeep: 0x4a2d16, hairFront: 0x8a5a30, hairFront2: 0x7a4e28, hairMinY: 1.7, locks: false
    }, -67.4, 0, 91.7, Math.PI, "#a9d4ff");
    const megan = makeNPC("megan", "Megan", {
      skin: "#b98562", top: 0xff4f9a, skirt: 0xe8b93c, lips: "#b0525e",
      hair: 0x2a1a12, hairDeep: 0x160d09, hairFront: 0x8a5a3c, hairFront2: 0x6b4423
    }, 32.6, 0, 91.7, Math.PI, "#ffe08a");
    const eve = makeNPC("eve", "Eve", {
      skin: "#f2d2bf", top: 0x9fe0c6, skirt: 0xffffff, lips: "#d27a82",
      hair: 0x14100e, hairDeep: 0x090606, hairFront: 0x221815, hairFront2: 0x1a1210
    }, 122.6, 0, 91.7, Math.PI, "#bfeedd");
    eve.size = 0.72;
    eve.group.scale.setScalar(0.72);

    // ---- Speech bubbles ----
    const bubblesEl = document.getElementById("bubbles");
    const bubbles = {};
    const _bv = new THREE.Vector3();
    // ---- Spoken voices (the browser's built-in text-to-speech) ----
    // PHASE 2: every character has their own pitch and pace, and a voice chosen by name and
    // gender (British English first). Dyer always gets a man's voice.
    const VOICE_STYLE = {
      margot: { pitch: 1.2, rate: 1.0, like: /maisie|libby|sonia|kate|uk english female/i },
      stella: { pitch: 0.98, rate: 0.88, like: /serena|hazel|martha|susan/i },
      olivia: { pitch: 1.32, rate: 1.02, like: /libby|maisie|kate|sonia/i },
      coco: { pitch: 1.08, rate: 1.1, like: /sonia|martha|susan|tessa|moira/i },
      dyer: { male: true, pitch: 0.9, rate: 0.9, like: /daniel|ryan|george|thomas|arthur|oliver|uk english male/i },
      dotty: { pitch: 1.42, rate: 1.06, like: /maisie|fiona|moira|kate/i },
      poppy: { pitch: 1.14, rate: 0.93, like: /hazel|susan|martha|serena/i },
      freya: { pitch: 1.24, rate: 1.15, like: /kate|sonia|karen|tessa/i },
      megan: { pitch: 1.3, rate: 1.05, like: /serena|libby|sonia|samantha/i },
      eve: { pitch: 1.55, rate: 0.94, like: /maisie|libby|fiona/i }
    };
    const VOICE_ORDER = ["margot", "dyer", "stella", "olivia", "coco", "dotty", "poppy", "freya", "megan", "eve"];
    const GIRL_NAMES = /female|woman|girl|samantha|victoria|karen|moira|tessa|fiona|kate|serena|martha|zira|hazel|susan|libby|sonia|maisie|jenny|aria|catherine|allison|ava|nicky|stephanie|emma|amy|joanna|salli|kimberly|ivy|michelle|clara|natasha|olivia|google us english/i;
    const BOY_NAMES = /\bmale\b|\bman\b|daniel|george|ryan|thomas|oliver|arthur|james|david|\bmark\b|\balex\b|\bfred\b|\btom\b|\blee\b|rishi|aaron|gordon|brian|matthew|joey|justin|russell|geraint|william|liam|noah|elliot|ethan|alfie|eddy|reed|rocko|grandpa|albert|bruce|ralph|junior/i;
    let girlVoices = [];
    let boyVoices = [];
    const voiceFor = {};           // the voice chosen for each character
    let voicesReady = false;
    let waitingSpeech = null;      // a line spoken before the voices had loaded
    let voiceWaitUntil = 0;
    let speakingNow = null;
    let speakWatchdog = 0;
    let toldNoVoices = false;
    let voicesOn = true;
    try {
      voicesOn = localStorage.getItem("neighbourhoodVoices") !== "off";
    } catch (err) {}
    function voiceGender(v) {
      const n = v.name || "";
      if (/female|woman|girl/i.test(n)) return "f";
      if (/\bmale\b|\bman\b/i.test(n)) return "m";
      if (GIRL_NAMES.test(n)) return "f";
      if (BOY_NAMES.test(n)) return "m";
      return "";
    }
    function pickVoice(st, pool, used) {
      let best = null, bestScore = -1e9;
      for (let i = 0; i < pool.length; i++) {
        const v = pool[i];
        let score = 0;
        if (/en[-_]GB/i.test(v.lang)) score += 100;                            // British English always wins
        if (st.like.test(v.name)) score += 3;                                   // a voice that suits them
        if (/natural|online|enhanced|premium/i.test(v.name)) score += 1;        // the nicer sounding ones
        score -= (used.get(v) || 0) * 2;                                        // share the voices out
        if (score > bestScore) {
          bestScore = score;
          best = v;
        }
      }
      if (best) used.set(best, (used.get(best) || 0) + 1);
      return best;
    }
    function loadVoices() {
      if (!window.speechSynthesis) return;
      const all = speechSynthesis.getVoices() || [];
      if (!all.length) return;
      const english = all.filter((v) => /^en/i.test(v.lang));
      girlVoices = english.filter((v) => voiceGender(v) === "f");
      boyVoices = english.filter((v) => voiceGender(v) === "m");
      const unknown = english.filter((v) => voiceGender(v) === "");
      const used = new Map();
      VOICE_ORDER.forEach((key) => {
        const st = VOICE_STYLE[key];
        // Dyer only ever gets a man's voice; the girls get a woman's, or failing that one we can't tell
        const pool = st.male ? boyVoices : girlVoices.length ? girlVoices : unknown;
        voiceFor[key] = pickVoice(st, pool, used);
      });
      voicesReady = true;
      if (waitingSpeech) {
        const w = waitingSpeech;
        waitingSpeech = null;
        speak(w[0], w[1]);
      }
    }
    if (window.speechSynthesis) {
      loadVoices();
      speechSynthesis.onvoiceschanged = loadVoices;
    }

    // The microphone stays open for the whole chat, but nothing it hears counts while it is "held":
    // while a neighbour is thinking or speaking, and for a moment afterwards.
    let micHoldUntil = 0;
    let micSkipBelow = 0;
    function holdMic(ms) {
      micHoldUntil = Math.max(micHoldUntil, performance.now() + ms);
    }
    function micHeld() {
      const now = performance.now();
      if (now < micHoldUntil) return true;
      return !!(voicesOn && window.speechSynthesis && speechSynthesis.speaking && now < speakWatchdog);
    }

    function speak(key, text) {
      const st = VOICE_STYLE[key];
      if (key === "margot" && muteMargotOnce) {
        muteMargotOnce = false;
        return;
      }
      if (!voicesOn || !st) return;
      if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) {
        if (!toldNoVoices) {
          toldNoVoices = true;
          toast("This browser can't read voices aloud, so everyone will use speech bubbles", 3500);
        }
        return;
      }
      const clean = String(text).replace(/[♪]/g, "").replace(/\s+/g, " ").trim();
      if (!clean) return;
      if (!voicesReady) loadVoices();
      if (!voicesReady) {
        // The browser is still loading its voices: say this the moment they arrive.
        // If they never do, carry on after a moment with the browser's default voice.
        if (!voiceWaitUntil) {
          voiceWaitUntil = performance.now() + 1500;
          setTimeout(() => {
            if (!waitingSpeech) return;
            const w = waitingSpeech;
            waitingSpeech = null;
            speak(w[0], w[1]);
          }, 1550);
        }
        if (performance.now() < voiceWaitUntil) {
          waitingSpeech = [key, text];
          holdMic(1600);
          return;
        }
      }
      const u = new SpeechSynthesisUtterance(clean);
      const v = voiceFor[key];
      if (v) {
        u.voice = v;
        u.lang = v.lang;
        u.pitch = st.pitch;
      } else {
        // No suitable voice installed: use the default one, pitched low for Dyer and a little higher for the girls
        u.lang = "en-GB";
        u.pitch = st.male ? 0.6 : Math.min(1.6, st.pitch + 0.25);
      }
      u.rate = st.rate;
      u.volume = 1; // the loudest the browser allows
      // Hold the microphone until this has been said (with a time limit in case the browser never tells us)
      const guess = Math.min(15000, 700 + (clean.length * 80) / st.rate);
      holdMic(guess);
      speakWatchdog = performance.now() + guess + 8000;
      const done = () => {
        if (speakingNow !== u) return;
        speakingNow = null;
        micHoldUntil = performance.now() + 450;
      };
      u.onend = done;
      u.onerror = done;
      speakingNow = u;
      if (speechSynthesis.pending) speechSynthesis.cancel();
      speechSynthesis.speak(u);
    }
    // ---- Voice chat: talking with the microphone (speech recognition) ----
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    const micBtn = document.getElementById("micBtn");
    const voiceBadge = document.getElementById("voiceBadge");
    const TYPE_INSTEAD = " You can still type or tap a reply.";
    let recog = null;
    let listening = false;
    let micChat = false;       // voice chat is switched on: keep taking turns, hands free
    let muteMargotOnce = false;
    let quietTurns = 0;
    let deafUntil = 0;
    let micPermission = "";    // "granted" only where the browser remembers the permission
    let micSessionStart = 0;
    const micRestarts = [];
    let badgeState = "";
    function updateVoiceUI() {
      const state = !listening ? "" : micHeld() || gig ? "wait" : "listen";
      if (state === badgeState) return;
      badgeState = state;
      voiceBadge.className = state;
      voiceBadge.textContent = state === "listen" ? "🎤 Listening… speak now" : state === "wait" ? "⏸ Microphone paused while they talk" : "";
    }
    function showMic() {
      micBtn.classList.toggle("listening", listening);
      micBtn.textContent = listening ? "🎤 Voice chat on (V to stop)" : "🎤 Talk";
      updateVoiceUI();
    }
    function checkMicPermission() {
      if (!navigator.permissions || !navigator.permissions.query) return;
      try {
        navigator.permissions.query({ name: "microphone" }).then((p) => {
          micPermission = p.state;
          p.onchange = () => (micPermission = p.state);
        }).catch(() => {});
      } catch (err) {}
    }
    function stopListening() {
      micChat = false;
      micHoldUntil = 0;
      const old = recog;
      recog = null;
      if (old) {
        try {
          old.abort();
        } catch (err) {}
      }
      listening = false;
      showMic();
    }
    function startListening() {
      if (!SpeechRec) {
        toast("Voice chat isn't available in this browser." + TYPE_INSTEAD, 3500);
        micChat = false;
        return false;
      }
      if (listening) return true;
      if (paused || gig || sleeping) return false;
      // One long listening session, so the browser only has to ask for the microphone once
      const mine = new SpeechRec();
      recog = mine;
      mine.lang = "en-GB";
      mine.continuous = true;
      mine.interimResults = true;
      mine.maxAlternatives = 1;
      micSkipBelow = 0;
      mine.onresult = (e) => {
        if (recog !== mine) return;
        // Ignore everything heard while a neighbour is thinking or talking (including their own
        // voice coming out of the speakers), even if the browser only finishes hearing it later
        if (micHeld() || gig) {
          micSkipBelow = e.results.length;
          chatInput.value = "";
          return;
        }
        let text = "";
        let final = false;
        for (let i = Math.max(e.resultIndex, micSkipBelow); i < e.results.length; i++) {
          text += e.results[i][0].transcript;
          if (e.results[i].isFinal) final = true;
        }
        if (!text) return;
        chatInput.value = text;
        if (final && text.trim()) {
          quietTurns = 0;
          chatInput.value = "";
          muteMargotOnce = true;
          sendChat(text.trim());
          muteMargotOnce = false;
        }
      };
      mine.onerror = (e) => {
        if (recog !== mine) return;
        if (e.error === "not-allowed" || e.error === "service-not-allowed") {
          micChat = false;
          toast("The microphone is blocked, so voice chat is off." + TYPE_INSTEAD, 3500);
        } else if (e.error === "network") {
          micChat = false;
          toast("Voice chat needs the internet." + TYPE_INSTEAD, 3500);
        } else if (e.error === "audio-capture") {
          micChat = false;
          toast("No microphone was found." + TYPE_INSTEAD, 3500);
        }
      };
      mine.onend = () => {
        if (recog !== mine) return;
        recog = null;
        listening = false;
        chatInput.value = "";
        const wanted = micChat && !paused;
        micChat = false;
        showMic();
        if (!wanted) return;
        // The browser stops listening after a long silence. Starting again can make it ask for the
        // microphone again, so only do that where the permission is remembered, and never in a loop.
        const now = performance.now();
        while (micRestarts.length && now - micRestarts[0] > 60000) micRestarts.shift();
        if (micPermission === "granted" && now - micSessionStart > 8000 && micRestarts.length < 2) {
          micRestarts.push(now);
          micChat = true;
          if (!startListening()) micChat = false;
          showMic();
          if (listening) return;
        }
        toast("The microphone has gone to sleep. Press V to talk again, or just type", 3500);
      };
      try {
        mine.start();
        listening = true;
        micSessionStart = performance.now();
        showMic();
        checkMicPermission();
        return true;
      } catch (err) {
        recog = null;
        listening = false;
        showMic();
        return false;
      }
    }
    function toggleMicTalk() {
      if (listening || micChat) {
        stopListening();
        toast("Voice chat off");
        return;
      }
      micChat = true;
      quietTurns = 0;
      micHoldUntil = 0;
      if (window.speechSynthesis) speechSynthesis.cancel();
      if (startListening()) toast("Voice chat on. Just talk to a neighbour!", 2600);
      else {
        micChat = false;
        if (SpeechRec) toast("Voice chat can't start just now." + TYPE_INSTEAD, 3000);
      }
      showMic();
    }
    micBtn.addEventListener("click", toggleMicTalk);

    function setVoices(on) {
      voicesOn = on;
      document.getElementById("voiceBtn").textContent = "Voices: " + (on ? "On" : "Off");
      if (!on && window.speechSynthesis) speechSynthesis.cancel();
      if (!on) micHoldUntil = 0;
      try {
        localStorage.setItem("neighbourhoodVoices", on ? "on" : "off");
      } catch (err) {}
    }
    document.getElementById("voiceBtn").addEventListener("click", () => setVoices(!voicesOn));
    setVoices(voicesOn);

    function say(key, obj, height, who, text, seconds, silent) {
      let b = bubbles[key];
      if (!b) {
        b = bubbles[key] = { el: document.createElement("div") };
        bubblesEl.appendChild(b.el);
      }
      b.el.className = silent ? "bubble thinking" : "bubble";
      b.obj = obj;
      b.height = height;
      b.ttl = seconds || 4.2;
      b.el.textContent = "";
      if (who) {
        const w = document.createElement("span");
        w.className = "who";
        w.textContent = who;
        b.el.appendChild(w);
      }
      b.el.appendChild(document.createTextNode(text));
      if (!silent) speak(key, text);
    }
    // A brief "..." over a neighbour while they think of a reply (never spoken aloud)
    function thinkBubble(npc) {
      say(npc.id, npc.group, 4.5 * (npc.size || 1), npc.name, "...", 1.3, true);
      holdMic(1100);
    }
    function margotSay(text, seconds) {
      say("margot", player, 4.0, "Margot", text, seconds);
    }
    function npcSay(npc, text, seconds) {
      say(npc.id, npc.group, 4.5 * (npc.size || 1), npc.name, text, seconds);
    }
    function updateBubbles(dt) {
      for (const key in bubbles) {
        const b = bubbles[key];
        if (b.ttl <= 0) {
          b.el.style.display = "none";
          continue;
        }
        b.ttl -= dt;
        _bv.set(b.obj.position.x, b.obj.position.y + b.height, b.obj.position.z);
        const far = _bv.distanceTo(camera.position) > 60;
        _bv.project(camera);
        if (far || _bv.z > 1 || b.ttl <= 0) {
          b.el.style.display = "none";
        } else {
          b.el.style.display = "block";
          b.el.style.left = ((_bv.x * 0.5 + 0.5) * window.innerWidth) + "px";
          b.el.style.top = ((-_bv.y * 0.5 + 0.5) * window.innerHeight) + "px";
        }
      }
    }

    // ---- What everyone says: a small built-in chatbot for each neighbour ----
    const MARGOT_LINES = [
      "Eminem is the best. Nobody raps that fast!",
      "I got multi skills at school!",
      "Snoop Dogg is so chill. I could listen all day.",
      "My chickens laid eggs this morning.",
      "I love you, Winnie! Best dog ever.",
      "Sushi is my favourite food in the world.",
      "K-pop is okay... but it's no Eminem.",
      "My big brother Oli is SO annoying.",
      "Mabel is my big sister. She's really cool.",
      "My dad is the best dad in the whole world.",
      "It's sweet shop Friday soon!",
      "Wilfred plays K-pop SO loud.",
      "I'm a singer, and I made this whole game!",
      "I'm saving my Girlblox for a jumbo squishie."
    ];

    const DEFAULT_NICE = {
      greet: ["Hello, Margot!"],
      howareyou: ["I'm good, thanks! How are you?"],
      thanks: ["You're welcome!", "Any time, Margot."],
      sorry: ["That's okay!", "Don't worry about it."],
      bye: ["Bye, Margot! See you soon.", "See you later! Say bye to Winnie for me."],
      joke: ["What do you call a squishie that tells jokes? A funny bun!", "Why did the cookie go to the doctor? It felt crumbly."],
      age: ["Old enough to know squishies are brilliant!"],
      night: ["It's getting late. Don't forget to go to bed!"],
      day: ["It's a lovely day on our street, isn't it?"],
      why: ["Hmm, good question. I'm not sure!", "Just because, I think."],
      yes: ["Brilliant!", "Yay!"],
      no: ["Oh, okay.", "Fair enough!"],
      likeq: ["{w}? Yes, I think so! Do you?", "I do like {w}. Not as much as squishies, though."],
      question: ["Good question! What do you think?", "Hmm, I'm not sure. Ask me another!"],
      rudeq: ["Am I? Sorry! I didn't mean to be."],
      compliment: ["Aw, thank you! That's so kind.", "Thanks! You're the cool one, though. You like rap music!"],
      music: ["You're so cool because you like rap music. Nobody else our age does!", "Everyone says you're cool for liking rap. I agree."],
      insult: ["Oh. That's not very kind, Margot."],
      multiskills: ["I heard you got multi skills, Margot! That's amazing.", "You got picked for multi skills! I'm so proud of you.", "Multi skills! I keep telling everyone my friend Margot got in."],
      mabel: ["Where's your big sister Mabel today?", "Mabel is so cool. Is she at home?", "Say hi to Mabel for me!"],
      oli: ["Is your big brother Oli being annoying again?", "Big brothers are always annoying. Oli especially, you said!"],
      chickens: ["How are your chickens, Margot? Have they laid any eggs?", "I love your chickens. Do they all have names?", "Does Winnie chase the chickens, or are they friends?"],
      sushi: ["You love sushi, don't you? I've never been brave enough to try it.", "Sushi is your favourite, isn't it? You're so grown up."],
      coke: ["I heard you drink your dad's Diet Cokes. Does he know?", "Your dad says his Diet Cokes keep vanishing. I wonder why, Margot!"],
      sweets: ["Is it sweet shop Friday yet? What are you going to get?", "Sweet shop Fridays are the best idea ever. Can I come?"],
      christmas: ["Are you excited about Christmas? I can't wait!", "Only a few sleeps until Christmas! What's on your list?"],
      advent: ["Have you got an advent calendar? Is it a nice one?", "I open my advent calendar before breakfast. Don't tell anyone."],
      holly: ["When are you next staying at your dad and Holly's house?", "Dad and Holly's house sounds fun. When are you going next?"],
      bin: ["Your dad is always asking you to put your rubbish in the bin!", "Put it in the bin, Margot! That's what your dad always says."],
      singer: ["I can't believe you're a real singer. That's so cool.", "A singer on our street! Can I have your autograph?"],
      game: ["I can't believe you actually made your own video game!", "You made a whole video game. And we're all in it! How?"],
      katseye: ["Is KATSEYE still cool? I can't keep up.", "Do you still like KATSEYE, or is it all rap now?"],
      roblox: ["I'd love to play Roblox with you one day.", "We should play Roblox together. What's your favourite game on it?"],
      sleepover: ["We should organise a sleepover! I'll bring the squishies.", "Sleepover at yours or mine? We need snacks. Lots of snacks."],
      chesterfield: ["I can't believe you went to Chesterfield school for a whole day!", "You went to Chesterfield school and saw Mabel's mate? Wow!"],
      chocolate: ["What are your favourite chocolates? Mine change every week.", "Do you save your favourite chocolates till last?"],
      creepy: ["I'm not going in the creepy house. I heard there are ghosts!", "The dolls in the creepy house watch you. Their heads actually turn!", "Did you go in the creepy house? You're so brave."],
      neighbour: ["She's really nice. We all play out on the street together.", "Everyone on our street is friends. Well, nearly everyone!"],
      dance: ["The dance studio is so much fun. Hit the green bit and you get a high score!", "I love dancing. Have you tried the dance studio?"],
      concert: ["The concert hall is open every day now. I'll be in the crowd cheering for you!", "Sing really loud at your concert. The fans love it!"],
      fashion: ["Primarny has loads of nice clothes. And handbags!", "I love your outfit, Margot."],
      jewellery: ["Pandota is so sparkly. I love their bracelets.", "A bracelet makes a lovely present, you know."],
      animals: ["Have you seen the squirrels in the trees? So cute.", "I like watching the birds fly over the street."],
      sport: ["I'm not very sporty, but I can run fast!"],
      art: ["I like drawing too. Mostly squishies."],
      flowers: ["The trees and flowers make our street so pretty."],
      bake: ["Cake! Now I'm hungry."],
      fallback: ["Ooh, {w}? Tell me more!", "Ha! You're funny, Margot.", "I never thought about {w} like that.", "Really? That's so interesting."],
      fallbackPlain: ["Tell me more!", "Ha! You're funny, Margot.", "Really? That's so interesting."]
    };

    const PERSONAS = {
      olivia: {
        greet: ["Hi Margot! I was hoping you'd come over.", "Margot! Hello! Is Winnie with you?", "Hiya! Come and chat."],
        howareyou: ["Really good, thanks! I've got my orange squishie in my pocket.", "Happy! School's finished, so now it's squishie time."],
        name: ["I'm Olivia, silly! I live in the orange house."],
        homework: ["Homework is SO boring. I'd rather squish a squishie.", "Ugh, homework. Boring, boring, boring.", "I do my homework fast so I can play. It's still boring though."],
        school: ["St John's was good today. We had art, my favourite.", "I like St John's, but I wish break time was longer.", "At St John's today everyone was talking about you getting multi skills!"],
        squishies: ["I LOVE squishies. The slow-rising ones are the best.", "My orange squishie is my favourite. It even smells like oranges!", "Squishies make homework less boring. That's a fact.", "Have you been to Squish Squish? Dyer has jumbo ones!"],
        eminem: ["Eminem is brilliant. We should make a playlist together.", "I love Eminem too! That's why we're friends."],
        snoop: ["Snoop Dogg is fun. But Eminem is my number one."],
        kpop: ["K-pop is alright. Does Wilfred still play it really loud?"],
        music: ["I like rap best. Eminem, obviously!", "Music is better than homework. Everything is better than homework."],
        dog: ["Winnie is the cutest dog on the whole street.", "Can I stroke Winnie? She's so soft. Like a squishie!"],
        colour: ["Orange is the best colour. My house, my top, my squishie, everything!", "Orange, orange, orange! Pink is nice too, like your house."],
        wilfred: ["Brothers! Is Wilfred being annoying again?"],
        dad: ["Your dad is really nice. He always waves at me."],
        food: ["Coco's hot chocolate is the best. Shall we go later?"],
        stella: ["Don't mind Stella. I think she's just grumpy.", "Stella was rude to me too. Maybe she needs a squishie."],
        coco: ["Coco is lovely. She raps while she makes the drinks!"],
        dyer: ["Dyer is so kind. He lets you squeeze the squishies before you buy."],
        house: ["I love my orange house. Yours has a music room though. So cool!"],
        car: ["Your pink car is amazing. Will you drive me to the café one day?"],
        compliment: ["Aww, thank you! You're my best friend, Margot.", "That's so kind. You're the nicest person on the street."],
        asks: [
          { q: "Do you love squishies too?", yes: "Yay! We should collect them together.", no: "What?! You just haven't squeezed the right one yet." },
          { q: "Have you done your homework yet?", yes: "Lucky! I've still got spellings to do. So boring.", no: "Me neither. Let's pretend it doesn't exist." },
          { q: "Shall we go to Squish Squish one day?", yes: "Yes! I'm saving up my Girlblox.", no: "Okay. More squishies for me then!" }
        ],
        chips: ["How was school?", "I got multi skills!"]
      },
      stella: {
        rude: true,
        greet: ["Oh. It's you.", "Margot. What do you want?", "Hello, I suppose."],
        howareyou: ["Better than you, obviously.", "I was fine until you turned up."],
        name: ["Princess Stella. Remember it."],
        eminem: ["Eminem? Ugh. That's just talking really fast.", "A real princess listens to harp music. Not Eminem."],
        snoop: ["Snoop Dogg is SO boring. My taste is far superior.", "Snoop Dogg? No thank you."],
        kpop: ["K-pop is better than your silly rap. There, I said it."],
        music: ["You still listen to rap? How embarrassing for you.", "I only listen to harp music. It's very royal."],
        dog: ["Is that your dog? My cat has better manners.", "Keep Winnie off my lawn."],
        school: ["My school is much fancier than St John's.", "St John's? Never heard of it. Well, barely."],
        homework: ["I finish my homework in five minutes. Obviously."],
        squishies: ["I have forty squishies. All limited edition.", "My squishies are better than yours. They're royal squishies."],
        colour: ["Purple is the royal colour. Orange and pink are for babies."],
        wilfred: ["Your brother has better taste in music than you."],
        dad: ["My dad built me two towers. Has yours?"],
        food: ["I don't drink mocha. I drink sparkling elderflower."],
        olivia: ["Olivia is far too cheerful. It's exhausting."],
        coco: ["Coco raps at me when I buy a cookie. So noisy."],
        dyer: ["Dyer said I squeeze the squishies too hard. Rude."],
        house: ["My house has towers, Margot. Yours doesn't."],
        car: ["A pink car? I'm getting a purple carriage."],
        compliment: ["I know.", "Obviously. But... thank you, I suppose.", "Are you being nice to me? Weird."],
        insult: ["How dare you! I'm a princess!", "Rude! I'm telling everyone.", "Says the girl who listens to Snoop Dogg."],
        rudeq: ["I'm not rude. I'm honest. There's a difference.", "...Nobody ever comes over to talk to me, alright?"],
        thanks: ["Don't mention it. Really. Don't."],
        sorry: ["You should be.", "Apology accepted. Just this once."],
        bye: ["Finally.", "Off you go, then."],
        joke: ["I don't tell jokes. I'm far too elegant."],
        age: ["A princess never tells."],
        night: ["It's late. Princesses need their beauty sleep. Go away."],
        day: ["The sun is shining on MY towers, mostly."],
        why: ["Because I said so.", "Because I'm a princess. That's why."],
        yes: ["Hmph."],
        no: ["Wrong."],
        likeq: ["{w}? Not really. I only like fancy things."],
        question: ["Why are you asking me?", "I don't have to answer that."],
        fallback: ["{w}? How dull.", "Whatever, Margot.", "Sorry, I wasn't listening.", "Is that supposed to impress me?"],
        fallbackPlain: ["Whatever, Margot.", "Sorry, I wasn't listening.", "Is that supposed to impress me?"],
        asks: [
          { q: "Do you actually LIKE that rap music?", yes: "Then there's no hope for you.", no: "Ha! I knew it. Wait, really?" },
          { q: "Have you seen my towers?", yes: "Good. Everyone should.", no: "Then look up, Margot. They're right there." }
        ],
        chips: ["Why are you so rude?", "I like your tiara"]
      },
      coco: {
        greet: ["Hey hey, Margot! Welcome in, lovely!", "♪ Margot's at the door, who could ask for more! ♪"],
        howareyou: ["I'm buzzing! I've had three mochas.", "Brilliant, lovely. The cookies came out perfect today."],
        name: ["I'm Coco! This is my café."],
        rapreq: ["♪ Cookies on the tray, have a brilliant day! ♪", "♪ Hot choc, don't stop, best in the whole shop! ♪", "♪ Steam goes hiss, drink goes fizz, Coco in the kitchen doing the biz! ♪", "♪ Winnie at your feet, tapping to the beat! ♪"],
        music: ["I rap while I work. Doechii is my hero!", "♪ Mocha in the cup, turn the music up! ♪", "Rap is the best. It keeps the coffee machine in time."],
        eminem: ["You like Eminem? Great taste, lovely!"],
        snoop: ["Snoop Dogg! So smooth. Like my hot chocolate."],
        kpop: ["K-pop has good dancing. But I'm a rap girl."],
        dog: ["Give Winnie a cuddle from me!", "Winnie can have a tiny bit of cookie. Just a crumb!"],
        food: ["Mocha, hot chocolate or a cookie? Press E at the counter, lovely.", "The cookies are still warm. Just saying.", "My favourite? Mocha. Coffee AND chocolate. Genius."],
        squishies: ["I've got a doughnut squishie by the till. It looks good enough to eat!", "Squishies are great. I squeeze one when the queue gets long."],
        school: ["School day done? You've earned a hot chocolate."],
        homework: ["Homework goes quicker with a cookie. Trust me."],
        stella: ["Stella's alright underneath. She always buys two cookies."],
        olivia: ["Olivia is a sweetheart. She always asks for orange juice."],
        dyer: ["Dyer brings me squishies and I bring him coffee. Good deal!"],
        compliment: ["Aw, you've made my day, lovely!"],
        asks: [
          { q: "Want to hear a rap?", yes: "♪ Margot and Winnie, coolest in the city! ♪", no: "No worries, lovely. I'll save it for later." },
          { q: "Have you tried my hot chocolate?", yes: "Good, isn't it? Secret recipe!", no: "Oh, you must! Press E at the counter." }
        ],
        chips: ["Rap for me!", "What's your favourite drink?"]
      },
      dyer: {
        greet: ["Hello, hello! Welcome to Squish Squish!", "Margot! Come in, have a squeeze."],
        howareyou: ["Very well, thank you! New squishies arrived this morning."],
        name: ["I'm Dyer. I run Squish Squish, the squishie shop."],
        best: ["The panda bun. Soft as a cloud.", "For you? The jumbo unicorn. It's the fanciest one I have."],
        squishies: ["Give one a squeeze. See how slowly it rises? That's the good foam.", "The cat mochi ones are tiny and very squishy.", "My favourite is the panda bun. Don't tell the others.", "Some of them are scented. The strawberry one smells like sweets!", "Jumbo ones are best for cuddling. Mini ones fit in your pocket."],
        food: ["I don't sell food, only squishies that LOOK like food. Please don't eat them!"],
        dog: ["Winnie is welcome, as long as she doesn't chew the stock!"],
        music: ["I play music in the shop all day. The squishies seem to like it."],
        eminem: ["I play Eminem in the shop sometimes. Good for stacking shelves."],
        snoop: ["Snoop Dogg is nice and relaxed. Like a slow-rising squishie."],
        school: ["Lots of children from St John's come in after school."],
        homework: ["Finish your homework first, then squishies. That's my rule."],
        stella: ["Stella squeezes them very hard. I have asked her to be gentle."],
        olivia: ["Olivia always buys the orange one. Every single time!"],
        coco: ["Coco makes the best mocha. I have one every morning."],
        colour: ["Pastel colours sell best. Pink, peach, mint. Very cute."],
        compliment: ["Thank you, that's very kind of you!"],
        asks: [
          { q: "Have you got a favourite squishie?", yes: "Wonderful! A good squishie is a friend for life.", no: "Then we must find you one! Press E at the counter." },
          { q: "Do you like the slow-rising ones?", yes: "Me too. Very relaxing.", no: "Then try a mochi one. They're stretchy!" }
        ],
        chips: ["Which squishie is best?", "Why are they so squishy?"]
      }
    };

    const INTENTS = [
      ["rudeq", /why are you (so |being )?(rude|mean|grumpy|horrible)/],
      ["insult", /\byou('| a)?re (so |really |very )?(rude|mean|horrible|annoying|boring|silly|stupid)|shut up|go away|hate you|\byou smell/],
      ["compliment", /\b(love|like) your\b|\byou('| a)?re (so |really |very )?(nice|kind|cool|pretty|funny|great|amazing|lovely|the best)|best friend|\bi like you\b/],
      ["thanks", /\b(thanks|thank you|cheers)\b/],
      ["sorry", /\bsorry\b/],
      ["bye", /\b(bye|goodbye|see you|gotta go|got to go|cya)\b/],
      ["greet", /^(hi|hey|hello|hiya|yo|morning|good morning|good evening|evening)\b/],
      ["howareyou", /how are you|how('| i)?s it going|are you (ok|okay|alright)|what('| i)?s up/],
      ["name", /your name|who are you/],
      ["rapreq", /rap for me|rap something|sing (for|to) me|do a rap/],
      ["best", /which.*(best|buy|get)|recommend|your favou?rite squish/],
      ["multiskills", /multi ?skills/],
      ["mabel", /mabel|\bsister\b/],
      ["oli", /\boli\b|oliver|big brother/],
      ["chickens", /chicken|\bhens?\b|\beggs?\b/],
      ["sushi", /sushi/],
      ["coke", /diet coke|\bcoke\b|\bcola\b/],
      ["sweets", /sweet shop|sweets|sweeties/],
      ["christmas", /christmas|xmas|santa|presents/],
      ["advent", /advent|calendar/],
      ["holly", /holly|dad'?s house|staying at/],
      ["bin", /rubbish|\bbin\b|litter/],
      ["singer", /singer|\bi sing\b|my song/],
      ["game", /video game|my game|made a game|made my own/],
      ["katseye", /katseye|katsye|kats eye/],
      ["roblox", /roblox/],
      ["sleepover", /sleepover|sleep over/],
      ["chesterfield", /chesterfield/],
      ["homework", /homework/],
      ["school", /school|st\.? ?john|teacher|lesson/],
      ["squishies", /squish/],
      ["eminem", /eminem|slim shady/],
      ["snoop", /snoop/],
      ["kpop", /k-?pop/],
      ["music", /music|\brap\b|song|sing|playlist|listen/],
      ["dog", /winnie|\bdog\b|puppy|jack russell/],
      ["wilfred", /wilfred|brother/],
      ["dad", /\bdad\b|father/],
      ["stella", /stella/],
      ["olivia", /olivia/],
      ["coco", /coco/],
      ["dyer", /dyer/],
      ["creepy", /creepy|haunted|ghost|spooky|scary|scared|dolls?\b/],
      ["neighbour", /dotty|poppy|freya|megan|\beve\b/],
      ["dance", /danc/],
      ["concert", /concert|gig|perform|stage|\bfans?\b/],
      ["fashion", /fashion|clothes|outfit|dress|handbag|\bbag\b|primarny|shopping|shoes/],
      ["jewellery", /jewel|bracelet|earring|necklace|tiara|pandota|sparkl/],
      ["animals", /squirrel|bird|animal|\bcat\b/],
      ["sport", /football|sport|\brace\b|running|goal/],
      ["art", /draw|paint|\bart\b|colouring|spots|dots/],
      ["flowers", /flower|garden|\bplant|poppies/],
      ["bake", /\bbak|cake|cupcake/],
      ["food", /mocha|coffee|hot choc|cookie|caf[eé]|hungry|food|\beat\b|drink/],
      ["chocolate", /chocolate/],
      ["colour", /colou?r|orange|pink|purple/],
      ["house", /house|home|tower|music room/],
      ["car", /\bcar\b|drive/],
      ["joke", /joke/],
      ["age", /how old/],
      ["time", /night|morning|sleep|tired|\bbed\b|\bday\b/],
      ["why", /^why\b/],
      ["yes", /^(yes|yeah|yep|yup|sure|ok|okay|of course|definitely|i do|me too)\b/],
      ["no", /^(no|nope|nah|not really|never)\b/]
    ];
    const STOP_WORDS = new Set(("the and you your that this with have what when where which about really just like love think " +
      "know want from they them were been because there their would could should into some more very much also then than does " +
      "did are was has had not but for can will its dont don't i'm im it's got get going have yesterday today tomorrow went").split(" "));

    const social = { friends: {}, giftDay: {}, crownGiven: false };
    // Shared across every world: coins, wardrobe and squishie bag travel with
    // the player (see shared/inventory.js). Falls back to this world's own
    // objects if the shared module hasn't loaded for some reason.
    const Profile = (window.SharedInventory && window.SharedInventory.load()) || { coins: 1000, closet: {}, worn: {}, squishieBag: {}, name: "Margot", save() {} };
    const squishieBag = Profile.squishieBag;
    function squishieCount() {
      let n = 0;
      for (const id in squishieBag) n += squishieBag[id];
      return n;
    }
    function addSquishie(id) {
      squishieBag[id] = (squishieBag[id] || 0) + 1;
      renderBag();
    }
    function takeSquishie(id) {
      if (!squishieBag[id]) return false;
      squishieBag[id]--;
      if (squishieBag[id] <= 0) delete squishieBag[id];
      renderBag();
      return true;
    }

    function pickLine(npc, key, list) {
      npc.mem = npc.mem || {};
      if (npc.mem[key] === undefined) npc.mem[key] = Math.floor(Math.random() * list.length);
      const line = list[npc.mem[key] % list.length];
      npc.mem[key]++;
      return line;
    }
    function personaLines(npc, key) {
      const p = PERSONAS[npc.id];
      return p[key] || (p.rude || p.own ? null : DEFAULT_NICE[key]) || null;
    }

    // Margot hands one over
    function giveSquishie(npc, text) {
      const p = PERSONAS[npc.id];
      let id = null;
      for (const k in squishieBag) {
        if (SQUISHIES[k].words.some((w) => text.indexOf(w) >= 0)) id = k;
      }
      if (!id) id = Object.keys(squishieBag).filter((k) => !SQUISHIES[k].keep)[0];   // never hand over the trophy by accident
      if (!id) {
        return p.rude ? "You haven't even got any squishies. Embarrassing."
          : "You haven't got any squishies yet! Dyer's shop, Squish Squish, is just down the road.";
      }
      takeSquishie(id);
      tradeStockAdd(npc, "s:" + id);
      const n = (social.friends[npc.id] = (social.friends[npc.id] || 0) + 1);
      spawnHeart(npc.group.position.x, npc.group.position.y + 4.2, npc.group.position.z);
      const what = SQUISHIES[id].name.toLowerCase();
      const an = /^[aeiou]/.test(what) ? "An" : "A";
      if (npc === stella) {
        if (n === 1) return an + " " + what + " squishie? For me? ...It's fine, I suppose.";
        if (n === 2) return "Another one? You're... actually quite nice, Margot.";
        return "Thank you. Don't tell anyone I said that.";
      }
      if (npc === olivia) {
        if (id === "orange") return "An ORANGE one?! Orange is my favourite! Thank you, Margot!";
        return an + " " + what + " squishie for me? Thank you! I'll keep it on my desk at St John's.";
      }
      if (npc === coco) return "Aw, you sweetheart! ♪ Squishie by the till, what a thrill! ♪";
      return "You're giving ME a squishie? That's a first! Thank you, Margot.";
    }

    // Margot asks for one
    function askForSquishie(npc) {
      if (PERSONAS[npc.id].noSquishie) return PERSONAS[npc.id].noSquishie;
      const today = social.giftDay[npc.id] === dayCount;
      if (npc === stella) {
        const n = social.friends.stella || 0;
        if (n < 2) return "No. Mine are limited edition. Get your own.";
        if (!social.crownGiven) {
          social.crownGiven = true;
          addSquishie("crown");
          return "Fine. You were nice to me. Take my royal crown squishie. Tell NO ONE.";
        }
        return "I already gave you my crown one. Don't push it.";
      }
      if (today) {
        return npc === dyer ? "One free sample a day, my friend! The rest are at the counter."
          : "I already gave you one today! Ask me again tomorrow.";
      }
      social.giftDay[npc.id] = dayCount;
      if (npc === olivia) {
        const id = ["strawberry", "bun", "cat"][dayCount % 3];
        addSquishie(id);
        return "Of course! Have my " + SQUISHIES[id].name.toLowerCase() + " one. Sharing squishies is the best.";
      }
      if (npc === coco) {
        addSquishie("doughnut");
        return "Go on then, lovely. Have the doughnut squishie from my counter jar!";
      }
      addSquishie("cat");
      return "A free one? Go on then. Here's a cat mochi sample, on the house!";
    }

    function botReply(npc, raw) {
      const p = PERSONAS[npc.id];
      const text = raw.toLowerCase().replace(/[’`]/g, "'").trim();
      npc.mem = npc.mem || {};
      const pending = npc.pending;
      npc.pending = null;
      const jailAnswer = jailChat(npc, text);
      if (jailAnswer) return jailAnswer;
      if (/\b(trade|trades|trading|swap|swaps|swapsies)\b/.test(text) && TRADERS[npc.id]) {
        npc.pending = pending && pending.thread ? null : pending;
        return openTrade(npc);
      }
      const storyAnswer = storyChat(npc, text, pending);
      if (storyAnswer) {
        npc.earn = 2;
        return storyAnswer;
      }

      if (/\b(everyone|everybody|all of you|you all|all)\b/.test(text) && /follow|come with|come along|come on|wait here|stay here|go home|stop/.test(text)) {
        const stop = /stop following|wait here|stay here|go home|don't follow|dont follow/.test(text);
        const names = setFollowAll(!stop);
        if (!names.length) return stop ? "Nobody's following you at the moment!" : canFollow(npc) ? "We're all here already!" : "There's nobody nearby who can come along just now.";
        toast(stop ? "Everyone is waiting here" : "Following you now: " + names.join(", "), 3000);
        if (!canFollow(npc)) return stop ? "Off they go, then." : "Go on, the lot of you. Have fun!";
        return stop ? "Okay! We'll all wait here." : names.length > 1 || !npc.following ? "Come on, everyone! Margot's leading the way!" : "Okay! I'll follow you. Lead the way!";
      }
      if (/stop following|stay here|wait here|go home|don't follow|dont follow/.test(text)) return setFollow(npc, false);
      if (/follow me|come with me|walk with me|come along|come on then/.test(text)) return setFollow(npc, !npc.following);
      if (/squish|\bone\b|yours|swap|trade/.test(text) &&
          /\b(can|could|may|please) i (have|get|borrow)\b|\bgive me\b|\bi want\b|\bswap\b|\btrade\b|\bshare\b/.test(text)) {
        return askForSquishie(npc);
      }
      if (/\b(here|have|take|gift|present)\b.*squish|squish.*\bfor you\b|\bgive you\b|\bhave (this|it|mine)\b|\bthis is for you\b/.test(text)) {
        return giveSquishie(npc, text);
      }
      // A question from the dialogue pack is waiting for Margot's answer
      if (pending && pending.thread) {
        const threaded = threadReply(npc, pending, text);
        if (threaded) return threaded;
      }
      if (pending && pending.yes && !pending.thread) {
        if (/^(yes|yeah|yep|yup|sure|ok|okay|of course|definitely|i do|me too|i did|i have)\b/.test(text)) return pending.yes;
        if (/^(no|nope|nah|not really|never|i don't|i didn't|i haven't)\b/.test(text)) return pending.no;
      }

      if (p.words) {
        for (let i = 0; i < p.words.length; i++) {
          if (p.words[i][0].test(text)) return pickLine(npc, "_w" + i, p.words[i][1]);
        }
      }
      if (/\bsecrets?\b/.test(text) && p.secrets) return secretLine(npc);
      if (/\btips?\b|\badvice\b/.test(text) && p.context && p.context.tip) return tipLine(npc);
      if (/ask me (something|anything|a question)|quiz me/.test(text)) {
        const asked = askSomething(npc);
        if (asked) return asked;
      }

      let key = null;
      for (let i = 0; i < INTENTS.length; i++) {
        if (INTENTS[i][1].test(text)) {
          key = INTENTS[i][0];
          if (key === "time") key = isNight ? "night" : "day";
          if (personaLines(npc, key)) break;
          key = null;
        }
      }
      // Longest interesting word, for answers that echo what you said
      let word = "";
      text.replace(/[^a-z' -]/g, "").split(/\s+/).forEach((w) => {
        if (w.length > 3 && !STOP_WORDS.has(w) && w.length > word.length) word = w;
      });
      // An answer to their open question ("next weekend", "the caramel ones") gets a fitting reply
      if (!key && pending && pending.any && !/\?\s*$/.test(text)) return pickLine(npc, "_any" + pending.q.length, pending.any);
      if (!key) {
        const like = text.match(/do you like (.+?)\??$/);
        if (like) {
          word = like[1];
          key = "likeq";
        } else if (/\?$/.test(text)) key = "question";
        else key = word ? "fallback" : "fallbackPlain";
      }
      if (key === "likeq" && !word) key = "question";
      let reply;
      if ((key === "fallback" || key === "fallbackPlain") && p.smart) {
        // Smart fallback: react in character, then steer back to something they love
        reply = packLine(npc, "smart", p.smart);
      } else {
        const lines = personaLines(npc, key) || personaLines(npc, "fallbackPlain") || DEFAULT_NICE.fallbackPlain;
        reply = pickLine(npc, key, lines).replace("{w}", word);
      }
      reply = reply.charAt(0).toUpperCase() + reply.slice(1);
      if (key === "insult") npc.earn = 0;

      // Keep the chat rolling with a question of their own now and then
      // Keep the chat rolling: sometimes they ask Margot something, sometimes they just natter
      const closing = key === "bye" || key === "insult";
      if (!closing && reply.indexOf("?") < 0) {
        const roll = Math.random();
        const tier = friendTier(npc);
        let extra = null;
        if (roll < 0.16) extra = contextLine(npc);
        if (extra) {
          // a remark about what is going on right now
        } else if (roll < 0.42 && p.threads) {
          const node = nextThread(npc);
          if (node) extra = beginThread(npc, node);
        } else if (roll < 0.56 && p.asks) {
          const ask = pickLine(npc, "_ask", p.asks);
          extra = ask.q;
          npc.pending = ask;
        } else if (roll < 0.68 && tier >= 1 && p.secrets) {
          extra = tier === 2 && Math.random() < 0.5 ? packLine(npc, "special", p.special) : packLine(npc, "secret", p.secrets);
        } else if (roll < 0.84 && p.chatter) {
          extra = pickLine(npc, "_chat", p.chatter);
        }
        if (extra) reply += " " + extra;
      }
      if (key === "bye") setTimeout(() => { if (talkingTo === npc) endConvo(); }, 1800);
      return reply;
    }

    // ---- Chat window: log, quick replies and typing ----
    const chatInput = document.getElementById("chatInput");
    const chatLogEl = document.getElementById("chatLog");
    const chipsEl = document.getElementById("chips");
    const chatLines = [];
    let talkingTo = null;
    let chipSel = 0;
    let chipList = [];
    let margotLine = 0;

    function logChat(who, text) {
      chatLines.push({ who, text, ttl: 14 });
      if (chatLines.length > 6) chatLines.shift();
      renderLog();
    }
    function renderLog() {
      chatLogEl.textContent = "";
      chatLines.forEach((l) => {
        const d = document.createElement("div");
        d.className = "logLine";
        const b = document.createElement("b");
        b.textContent = l.who + ": ";
        d.appendChild(b);
        d.appendChild(document.createTextNode(l.text));
        chatLogEl.appendChild(d);
      });
    }
    function renderChips() {
      chipsEl.textContent = "";
      chipList.forEach((txt, i) => {
        const c = document.createElement("div");
        c.className = "chip" + (usingPad && i === chipSel ? " selected" : "");
        c.textContent = txt;
        c.addEventListener("click", () => useChip(txt));
        chipsEl.appendChild(c);
      });
    }
    function chipsFor(npc) {
      const p = PERSONAS[npc.id];
      let list = jailChips(npc).concat(storyChips(npc));
      // Quick answers to whatever they have just asked
      if (npc.pending) list = list.concat(npc.pending.chips || (npc.pending.yes || npc.pending.no ? ["Yes!", "No"] : []));
      list = list.concat(["Hi!"]);
      if (!npc.counter && !npc.noFollow) list.push(npc.following ? "Stop following me" : "Follow me!");
      // Group commands, when there is a group to command
      if (npcs.some((n) => n !== npc && canFollow(n) && !n.following && Math.hypot(player.position.x - n.group.position.x, player.position.z - n.group.position.z) <= 30)) list.push("Everyone follow me!");
      if (followerCount() >= 2) list.push("Everyone wait here");
      list = list.concat(p.chips);
      if (TRADERS[npc.id] && !TRADERS[npc.id].refuse) list.push("Let's trade!");
      if (p.threads) list.push("Ask me something!");
      if (p.secrets && friendTier(npc) >= 1) list.push("Tell me a secret");
      if (p.context && p.context.tip) list.push("Any squishie tips?");
      return list.concat(["Do you like squishies?", "Give a gift", "Can I have a squishie?", "Bye!"]);
    }
    function useChip(txt) {
      if (txt === "Give a gift") toggleBag(true);
      else sendChat(txt);
    }
    function chipMove(step) {
      if (!chipList.length) return;
      chipSel = (chipSel + step + chipList.length) % chipList.length;
      renderChips();
    }

    function startConvo(npc) {
      talkingTo = npc;
      clearThread(npc);
      npc.asked = {};
      chipSel = 0;
      chipList = chipsFor(npc);
      renderChips();
      renderTier();
      chatInput.placeholder = "Say something to " + npc.name + "... (Esc to stop)";
      const hello = jailOpening(npc) || storyOpening(npc) || openingLine(npc);
      // A storyline scene can add quick replies of its own
      chipList = chipsFor(npc);
      renderChips();
      npcSay(npc, hello, Math.min(9, 4 + hello.length / 22));
      logChat(npc.name, hello);
      if (!usingPad) openChat();
    }
    function endConvo() {
      if (talkingTo) {
        // Ending a chat forgets the question that was waiting for an answer
        clearThread(talkingTo);
        talkingTo.asked = {};
      }
      talkingTo = null;
      chipList = [];
      renderChips();
      renderTier();
      chatInput.placeholder = "Press / to chat";
      chatInput.blur();
    }

    function sendChat(text) {
      text = String(text).trim().slice(0, 80);
      if (!text) return;
      if (isSwearing(text)) {
        // The rude word itself is never shown or spoken
        margotSay("Oops! That was a rude word.", 3);
        logChat("Margot", "(a rude word)");
        if (margotJailed()) toast("Language, Margot! Fat Daddy is not impressed", 3000);
        else jailCatch("swear");
        return;
      }
      margotSay(text, 5);
      logChat("Margot", text);
      if (/winnie/i.test(text) && dogDistance() < 12) {
        dogHappy = 2.2;
        spawnHeart(dog.position.x, dog.position.y + 2.0, dog.position.z);
      }
      let target = talkingTo;
      if (!target) {
        let nd = 10;
        npcs.forEach((n) => {
          const d = Math.hypot(player.position.x - n.group.position.x, player.position.z - n.group.position.z);
          if (d < nd) {
            nd = d;
            target = n;
          }
        });
        if (target) {
          talkingTo = target;
          chipList = chipsFor(target);
          chatInput.placeholder = "Say something to " + target.name + "... (Esc to stop)";
          renderChips();
          renderTier();
        }
      }
      if (target) {
        const npc = target;
        thinkBubble(npc);
        setTimeout(() => {
          const tierBefore = friendTier(npc);
          npc.earn = 1;
          const reply = botReply(npc, text);
          npcSay(npc, reply, Math.min(9, 4.5 + reply.length / 22));
          logChat(npc.name, reply);
          // Chatting slowly builds the friendship
          addChatPoints(npc, npc.earn);
          tierCheck(npc, tierBefore);
          if (talkingTo === npc) {
            chipList = chipsFor(npc);
            // Their question's quick answers go first, so start the highlight there
            if (npc.pending) chipSel = 0;
            if (chipSel >= chipList.length) chipSel = 0;
            renderChips();
          }
          // The microphone opens again by itself once the reply has been spoken (or straight away with voices off)
        }, 900);
      } else if (dogDistance() < 8) {
        setTimeout(() => {
          say("winnie", dog, 2.3, "Winnie", "Woof! Woof!", 3);
          logChat("Winnie", "Woof! Woof!");
          dogHappy = 2.2;
        }, 700);
      }
    }

    function margotSays() {
      const text = MARGOT_LINES[margotLine % MARGOT_LINES.length];
      margotLine++;
      sendChat(text);
    }

    function openChat() {
      for (const k in keys) keys[k] = false;
      if (document.pointerLockElement) document.exitPointerLock();
      chatInput.focus();
    }
    chatInput.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") {
        const text = chatInput.value;
        chatInput.value = "";
        if (!text.trim()) {
          chatInput.blur();
          return;
        }
        if (window.SharedChat) window.SharedChat.send(text);
        else sendChat(text);
        if (!talkingTo) chatInput.blur();
      } else if (e.key === "Escape") {
        chatInput.value = "";
        if (talkingTo) endConvo();
        chatInput.blur();
      }
    });
    chatInput.addEventListener("keyup", (e) => e.stopPropagation());

    // ---- Coins, inventory bar and the café shop ----
    const ITEMS = {
      mocha: { name: "Mocha", icon: "☕", price: 5 },
      hotchoc: { name: "Hot Choc", icon: "🍫", price: 4, full: "Hot Chocolate" },
      cookie: { name: "Cookie", icon: "🍪", price: 3 },
      sandwich: { name: "Sandwich", icon: "🥪" }, pasta: { name: "Pasta Pot", icon: "🍝" }, wrap: { name: "Wrap", icon: "🌯" },
      crisps: { name: "Crisps", icon: "🍟" }, apple: { name: "Apple", icon: "🍎" }, cupcake: { name: "Cupcake", icon: "🧁" },
      juice: { name: "Juice", icon: "🧃" }, water: { name: "Water", icon: "💧" }, smoothie: { name: "Smoothie", icon: "🥤" }
    };
    const SHOP_LIST = ["mocha", "hotchoc", "cookie"];
    const inventory = [null, null, null, null, null, null, null, null];
    let coins = Profile.coins || 2000;
    let selectedSlot = 0;
    let eatTimer = 0;
    let speedBoost = 0;
    const hotbarEl = document.getElementById("hotbar");
    const coinEl = document.getElementById("coinText");

    function renderHotbar() {
      Profile.coins = coins;
      Profile.save();
      hotbarEl.textContent = "";
      inventory.forEach((it, i) => {
        const s = document.createElement("div");
        s.className = "slot" + (i === selectedSlot ? " selected" : "");
        const num = document.createElement("span");
        num.className = "num";
        num.textContent = String(i + 1);
        s.appendChild(num);
        if (it) {
          const ic = document.createElement("span");
          ic.className = "icon";
          ic.textContent = ITEMS[it.id].icon;
          s.appendChild(ic);
          const lb = document.createElement("span");
          lb.className = "label";
          lb.textContent = ITEMS[it.id].name;
          s.appendChild(lb);
          if (it.count > 1) {
            const ct = document.createElement("span");
            ct.className = "count";
            ct.textContent = "x" + it.count;
            s.appendChild(ct);
          }
        }
        s.addEventListener("click", () => useSlot(i));
        hotbarEl.appendChild(s);
      });
      coinEl.textContent = String(coins);
    }

    function addItem(id) {
      let slot = inventory.findIndex((it) => it && it.id === id);
      if (slot < 0) slot = inventory.findIndex((it) => !it);
      if (slot < 0) return false;
      if (inventory[slot]) inventory[slot].count++;
      else inventory[slot] = { id, count: 1 };
      renderHotbar();
      return true;
    }

    function selectSlot(step) {
      selectedSlot = (selectedSlot + step + 8) % 8;
      renderHotbar();
    }

    function useSlot(i) {
      selectedSlot = i;
      const it = inventory[i];
      if (!it || sleeping) {
        renderHotbar();
        return;
      }
      it.count--;
      if (it.count <= 0) inventory[i] = null;
      eatTimer = 1.4;
      if (it.id === "mocha") {
        speedBoost = 20;
        margotSay("Mmm, mocha! I feel super speedy!");
      } else if (it.id === "hotchoc") {
        margotSay("Hot chocolate. So warm and cosy.");
        spawnHeart(player.position.x, player.position.y + 3.9, player.position.z);
      } else if (it.id === "cookie") {
        margotSay("Yum! Best cookie ever.");
        if (dogDistance() < 8) dogHappy = 2.2;
      } else {
        margotSay("Mmm, " + ITEMS[it.id].name.toLowerCase() + ". Meal deals are the best!");
      }
      renderHotbar();
    }

    let shopOpen = false;
    let shopSel = 0;
    let shopDef = null;
    let mealPick = [];
    const shopPanel = document.getElementById("shopPanel");
    const shopItemsEl = document.getElementById("shopItems");
    const shopHintEl = document.getElementById("shopHint");
    const MEAL = [
      { step: "Pick your main", ids: ["sandwich", "pasta", "wrap"] },
      { step: "Pick your snack", ids: ["crisps", "apple", "cupcake"] },
      { step: "Pick your drink", ids: ["juice", "water", "smoothie"] }
    ];
    function shopDefFor(kind) {
      const parts = kind.split(":");
      if (kind === "squish") {
        return {
          title: "Squish Squish", npc: dyer,
          rows: SQUISH_SHOP.map((id) => ({
            icon: SQUISHIES[id].icon, name: SQUISHIES[id].name + " squishie", price: SQUISHIES[id].price,
            buy: () => { addSquishie(id); return true; },
            thanks: "One " + SQUISHIES[id].name.toLowerCase() + " squishie! Give it a good squeeze."
          })),
          poor: "Not enough Girlblox, my friend. Sleep at night and your dad leaves pocket money!"
        };
      }
      if (kind === "cafe") {
        return {
          title: "Coco's Café", npc: coco,
          rows: SHOP_LIST.map((id) => ({
            icon: ITEMS[id].icon, name: ITEMS[id].full || ITEMS[id].name, price: ITEMS[id].price,
            buy: () => addItem(id),
            thanks: "One " + (ITEMS[id].full || ITEMS[id].name).toLowerCase() + ", made with love. Enjoy!",
            full: "Your pockets are full! Eat something first."
          })),
          poor: "Not enough Girlblox, lovely. Dad leaves you pocket money when you sleep!"
        };
      }
      if (parts[0] === "meal") {
        const step = Number(parts[1] || 0);
        if (step === 0) mealPick = [];
        return {
          title: "Sumpermarkey Meal Deal · " + MEAL[step].step + " (" + (step + 1) + " of 3)",
          rows: MEAL[step].ids.map((id) => ({ icon: ITEMS[id].icon, name: ITEMS[id].name, priceText: step === 2 ? "5 Girlblox for all 3" : "", pick: id, step })),
          poor: "A meal deal costs 5 Girlblox and you haven't got enough."
        };
      }
      if (kind === "pandota") {
        return {
          title: "Pandota Jewellery",
          rows: Object.keys(CATALOG).filter((id) => CATALOG[id].cat === "jewel").map((id) => ({
            icon: CATALOG[id].icon, name: CATALOG[id].name + (closet[id] ? " (have " + closet[id] + ")" : ""), price: CATALOG[id].price,
            buy: () => { addCloset(id, true); return true; }, after: () => { closeShop(); toggleWardrobe(true, "jewel"); },
            thanks: CATALOG[id].name + " added to your wardrobe"
          })),
          poor: "You need more Girlblox for that one."
        };
      }
      if (kind === "primarny") {
        return {
          title: "Primarny",
          rows: ["top", "bottom", "dress", "shoes", "bag"].map((cat) => ({ icon: CAT_INFO[cat].icon, name: CAT_INFO[cat].label, priceText: CAT_INFO[cat].price + " each", sub: "primarny:" + cat }))
            .concat([{ icon: "🚪", name: "Open my wardrobe", priceText: "", act: () => { closeShop(); toggleWardrobe(true); } }])
        };
      }
      if (parts[0] === "primarny") {
        const cat = parts[1];
        return {
          title: "Primarny · " + CAT_INFO[cat].label,
          rows: [{ icon: "⬅️", name: "Back", priceText: "", sub: "primarny" }].concat(
            Object.keys(CATALOG).filter((id) => CATALOG[id].cat === cat).map((id) => ({
              swatch: CATALOG[id].hex, name: CATALOG[id].name + (closet[id] ? " (have " + closet[id] + ")" : ""), price: CATALOG[id].price,
              buy: () => { addCloset(id, true); return true; }, after: () => { closeShop(); toggleWardrobe(true, cat); },
              thanks: CATALOG[id].name + " added to your wardrobe"
            }))),
          poor: "You need more Girlblox for that one."
        };
      }
      return {
        title: "H&B Home",
        rows: Object.keys(FURN).map((id) => ({
          icon: FURN[id].icon, name: FURN[id].name + (homeInv[id] ? " (have " + homeInv[id] + ")" : ""), price: FURN[id].price,
          buy: () => { homeInv[id] = (homeInv[id] || 0) + 1; return true; },
          thanks: FURN[id].name + " bought! Press Decorate at home to place it."
        })),
        poor: "You need more Girlblox for that one."
      };
    }
    function shopSay(text, seconds) {
      if (shopDef && shopDef.npc) npcSay(shopDef.npc, text, seconds || 4);
      else toast(text);
    }
    function shopRowCount() {
      return shopDef.rows.length + (shopDef.npc ? 1 : 0);
    }
    function renderShop() {
      if (!shopDef) return;
      shopPanel.querySelector(".shopTitle").textContent = shopDef.title;
      shopItemsEl.textContent = "";
      const rows = shopDef.rows.map((r) => ({ icon: r.icon, swatch: r.swatch, name: r.name, price: r.priceText !== undefined ? r.priceText : r.price + " Girlblox" }));
      if (shopDef.npc) rows.push({ icon: "💬", name: "Chat with " + shopDef.npc.name, price: "" });
      rows.forEach((r, i) => {
        const row = document.createElement("div");
        row.className = "shopRow" + (i === shopSel ? " selected" : "");
        let ic;
        if (r.swatch !== undefined) {
          ic = document.createElement("span");
          ic.className = "swatch";
          ic.style.background = "#" + r.swatch.toString(16).padStart(6, "0");
        } else {
          ic = document.createElement("span");
          ic.className = "icon";
          ic.textContent = r.icon;
        }
        const nm = document.createElement("span");
        nm.textContent = (i < 9 ? (i + 1) + ". " : "") + r.name;
        const pr = document.createElement("span");
        pr.className = "price";
        pr.textContent = r.price;
        row.appendChild(ic);
        row.appendChild(nm);
        row.appendChild(pr);
        row.addEventListener("click", () => shopAction(i));
        shopItemsEl.appendChild(row);
        if (i === shopSel && usingPad) row.scrollIntoView({ block: "nearest" });
      });
      shopHintEl.textContent = usingPad
        ? "D-Pad Up / Down to choose · X to pick · B to close"
        : "Press 1-" + Math.min(9, rows.length) + " or click to pick · Esc to close";
    }
    function openShop(kind, at) {
      shopDef = shopDefFor(kind);
      shopDef.at = at;
      shopOpen = true;
      shopSel = 0;
      shopPanel.style.display = "block";
      toggleBag(false);
      renderShop();
      if (shopDef.npc) npcSay(shopDef.npc, tierGreeting(shopDef.npc), 4);
    }
    function closeShop() {
      shopOpen = false;
      shopPanel.style.display = "none";
    }
    function shopMove(step) {
      const n = shopRowCount();
      shopSel = (shopSel + step + n) % n;
      renderShop();
    }
    function shopGoto(kind) {
      const at = shopDef.at;
      shopDef = shopDefFor(kind);
      shopDef.at = at;
      shopSel = 0;
      renderShop();
    }
    function shopAction(i) {
      if (!shopDef || i >= shopRowCount()) return;
      shopSel = i;
      if (i === shopDef.rows.length) {
        const npc = shopDef.npc;
        closeShop();
        startConvo(npc);
        return;
      }
      const row = shopDef.rows[i];
      if (row.act) {
        row.act();
        return;
      }
      if (row.sub) {
        shopGoto(row.sub);
        return;
      }
      if (row.pick) {
        mealPick[row.step] = row.pick;
        if (row.step < 2) {
          shopGoto("meal:" + (row.step + 1));
          return;
        }
        if (coins < 5) shopSay(shopDef.poor);
        else {
          // Check there is room for all three before taking any money
          const need = mealPick.filter((id) => !inventory.some((it) => it && it.id === id)).length;
          const free = inventory.filter((it) => !it).length;
          if (need > free) shopSay("Your pockets are too full for a meal deal. Eat something first!");
          else {
            mealPick.forEach((id) => addItem(id));
            coins -= 5;
            shopSay("Meal deal! " + mealPick.map((id) => ITEMS[id].name).join(", ") + " for 5 Girlblox");
          }
        }
        renderHotbar();
        shopGoto("meal:0");
        return;
      }
      if (coins < row.price) shopSay(shopDef.poor, 5);
      else if (row.buy() === false) shopSay(row.full || "You can't carry any more!", 4.5);
      else {
        coins -= row.price;
        shopSay(row.thanks);
        renderHotbar();
        if (row.after) {
          row.after();
          return;
        }
      }
      renderHotbar();
      if (shopOpen) {
        const keep = shopSel;
        const title = shopDef.title;
        // Refresh "have N" labels without losing your place
        if (title.indexOf("Primarny ·") !== 0 && title !== "Pandota Jewellery" && title !== "H&B Home") renderShop();
        else {
          const kind = title === "H&B Home" ? "home" : title === "Pandota Jewellery" ? "pandota" : null;
          if (kind) {
            shopGoto(kind);
            shopSel = keep;
          }
          renderShop();
        }
      }
    }
    function onDigit(n) {
      if (quiz) quizAnswer(n - 1);
      else if (trade) tradeToggleMine(n - 1);
      else if (shopOpen) shopAction(n - 1);
      else if (n <= 8) useSlot(n - 1);
    }
    renderHotbar();

    // ---- Bag: squishies, plus handbags and jewellery you can give away ----
    const bagPanel = document.getElementById("bagPanel");
    const bagItemsEl = document.getElementById("bagItems");
    const bagHintEl = document.getElementById("bagHint");
    const bagBtn = document.getElementById("bagBtn");
    let bagOpen = false;
    function giftTo(npc, sayText, fn) {
      margotSay(sayText, 4);
      logChat("Margot", sayText);
      thinkBubble(npc);
      setTimeout(() => {
        const tierBefore = friendTier(npc);
        const reply = fn();
        npcSay(npc, reply, 6);
        logChat(npc.name, reply);
        tierCheck(npc, tierBefore);
        if (talkingTo === npc) {
          chipList = chipsFor(npc);
          if (chipSel >= chipList.length) chipSel = 0;
          renderChips();
        }
      }, 900);
    }
    function renderBag() {
      const gifts = Object.keys(closet).filter((id) => CATALOG[id] && CATALOG[id].gift);
      bagBtn.textContent = "Bag (" + (squishieCount() + gifts.reduce((n, id) => n + closet[id], 0)) + ")";
      if (!bagOpen) return;
      bagPanel.querySelector(".shopTitle").textContent = "My Bag";
      bagItemsEl.textContent = "";
      const row = (icon, name, count, fn) => {
        const r = document.createElement("div");
        r.className = "shopRow";
        const ic = document.createElement("span");
        ic.className = "icon";
        ic.textContent = icon;
        const nm = document.createElement("span");
        nm.textContent = name;
        const ct = document.createElement("span");
        ct.className = "price";
        ct.textContent = "x" + count;
        r.appendChild(ic);
        r.appendChild(nm);
        r.appendChild(ct);
        r.addEventListener("click", fn);
        bagItemsEl.appendChild(r);
      };
      const ids = Object.keys(squishieBag);
      ids.forEach((id) => row(SQUISHIES[id].icon, squishName(id), squishieBag[id], () => {
        if (id === "autograph") margotSay("Signed by Sir Cuddles himself! I'm keeping this for ever.");
        else if (talkingTo) sendChat("Here, have my " + SQUISHIES[id].name.toLowerCase() + " squishie!");
        else {
          margotSay("Squiiiish... my " + SQUISHIES[id].name.toLowerCase() + " one is so soft!");
          eatTimer = 1.2;
        }
      }));
      gifts.forEach((id) => row(CATALOG[id].icon, CATALOG[id].name, closet[id], () => {
        if (talkingTo) {
          const npc = talkingTo;
          giftTo(npc, "This " + CATALOG[id].name.toLowerCase() + " is for you!", () => giveItem(npc, id));
        } else toggleWardrobe(true, CATALOG[id].cat);
      }));
      bagHintEl.textContent = ids.length + gifts.length
        ? (talkingTo ? "Click something to give it to " + talkingTo.name : "Click a squishie to squish it. In a chat, click anything to give it away.")
        : "Empty! Squish Squish sells squishies, and Pandota and Primarny sell presents.";
    }
    function toggleBag(force) {
      bagOpen = force === undefined ? !bagOpen : force;
      if (bagOpen) {
        if (wardrobeOpen) toggleWardrobe(false);
        if (decorOpen) toggleDecor(false);
      }
      bagPanel.style.display = bagOpen ? "block" : "none";
      renderBag();
    }
    bagBtn.addEventListener("click", () => toggleBag());

    // ---- Saving, loading and pausing ----
    // Multiple save slots, picked from the title screen before play starts.
    const SAVE_SLOTS = 4;
    function slotKey(n) { return "neighbourhoodSave_v1_slot" + n; }
    let currentSlot = null;
    let currentSlotName = "Player";
    const toastEl = document.getElementById("toast");
    let toastTimer = null;
    function toast(text, ms) {
      toastEl.textContent = text;
      toastEl.style.opacity = "1";
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => (toastEl.style.opacity = "0"), ms || 1800);
    }
    function saveGame(quiet) {
      if (!currentSlot) return false;
      const out = sitting ? { x: sitting.x, z: sitting.z + 1.4 } : driving ? carOffset(-3.3, -0.6) : player.position;
      const data = {
        v: 1,
        name: currentSlotName,
        px: out.x, pz: out.z, yaw: camYaw,
        hour: dayHour, day: dayCount,
        girlblox: coins,
        inventory: inventory,
        squishies: squishieBag,
        social: social,
        story: story,
        cabinet: cabinet,
        cabinet2: cabinet2,
        scooter: scooting ? [player.position.x, player.position.z, player.rotation.y] : [scooter.position.x, scooter.position.z, scooter.rotation.y],
        car: [car.position.x, car.position.z, carHeading],
        doorOpen: doorOpen,
        closet: closet, worn: worn, homeInv: homeInv,
        placed: placed.map((q) => ({ id: q.id, x: q.x, z: q.z, rot: q.rot, on: q.on }))
      };
      try {
        localStorage.setItem(slotKey(currentSlot), JSON.stringify(data));
        if (!quiet) toast("Game saved");
        return true;
      } catch (err) {
        if (!quiet) toast("Could not save in this browser");
        return false;
      }
    }
    function loadGame() {
      if (!currentSlot) return false;
      let data = null;
      try {
        data = JSON.parse(localStorage.getItem(slotKey(currentSlot)) || "null");
      } catch (err) {
        data = null;
      }
      if (!data || data.v !== 1) return false;
      currentSlotName = data.name || currentSlotName;
      player.position.set(Number(data.px) || 0, 0, Number(data.pz) || 10.5);
      camYaw = Number(data.yaw) || 0;
      dayHour = Math.max(0, Math.min(23.99, Number(data.hour) || 9));
      dayCount = Math.max(1, Math.floor(Number(data.day) || 1));
      coins = Math.max(0, Math.floor(Number(data.girlblox) || 0));
      (data.inventory || []).slice(0, 8).forEach((it, i) => {
        inventory[i] = it && ITEMS[it.id] ? { id: it.id, count: Math.max(1, Math.floor(it.count) || 1) } : null;
      });
      for (const id in (data.squishies || {})) {
        if (SQUISHIES[id]) squishieBag[id] = Math.max(1, Math.floor(data.squishies[id]) || 1);
      }
      if (data.social) {
        Object.assign(social.friends, data.social.friends || {});
        Object.assign(social.giftDay, data.social.giftDay || {});
        social.crownGiven = !!data.social.crownGiven;
      }
      if (Array.isArray(data.car)) {
        car.position.set(Number(data.car[0]) || CAR_SPAWN.x, 0, Number(data.car[1]) || CAR_SPAWN.z);
        carHeading = Number(data.car[2]) || 0;
      }
      if (data.doorOpen && !doorOpen) toggleDoor();
      if (data.social) {
        social.npcWear = data.social.npcWear || {};
        social.gigDay = data.social.gigDay;
        social.spinDay = Math.max(0, Math.floor(Number(data.social.spinDay) || 0));
        social.danceBest = data.social.danceBest || 0;
        social.chatPts = data.social.chatPts || {};
        social.chatDay = data.social.chatDay || {};
        social.favourDay = data.social.favourDay || {};
        social.schoolDay = data.social.schoolDay;
        social.jailDay = Math.max(0, Math.floor(Number(data.social.jailDay) || 0));
        social.jailWhy = data.social.jailWhy === "swear" ? "swear" : "speed";
        social.jailRoll = Math.max(0, Math.floor(Number(data.social.jailRoll) || 0));
        social.speedStrikes = Math.max(0, Math.min(4, Math.floor(Number(data.social.speedStrikes) || 0)));
        const pr = data.social.prisoner;
        social.prisoner = pr && PRISONERS[pr.id] ? { id: pr.id, day: Number(pr.day) || 0 } : null;
        social.snackDay = data.social.snackDay || {};
        ["deliveryDay", "parcel", "parcelOpenDay", "autographs", "autoDay"].forEach((k) => (social[k] = Math.max(0, Math.floor(Number(data.social[k]) || 0))));
        social.goldTeddy = !!data.social.goldTeddy;
        social.trade = data.social.trade && typeof data.social.trade === "object" ? data.social.trade : {};
        social.tradeDay = data.social.tradeDay || {};
        social.swaps = Math.max(0, Math.floor(Number(data.social.swaps) || 0));
        social.goldStars = Math.max(0, Math.floor(Number(data.social.goldStars) || 0));
      }
      // The display cabinet: old saves start with empty shelves
      [data.cabinet, data.cabinet2].forEach((list, i) => {
        const cab = CABINETS[i];
        if (Array.isArray(list)) {
          list.forEach((k) => {
            const type = typeof k === "string" ? k.charAt(0) : "";
            if ((type === "s" || type === "c") && tradeInfo(k) && cabinetCount(type, cab) < (type === "s" ? CAB.squishies : CAB.small)) cab.items.push(k);
          });
        }
        rebuildCabinet(cab);
      });
      // The scooter is wherever Margot left it (old saves: by the porch)
      if (Array.isArray(data.scooter) && isFinite(data.scooter[0] + data.scooter[1])) {
        scooter.position.set(Number(data.scooter[0]), groundHeight(Number(data.scooter[0]), Number(data.scooter[1])), Number(data.scooter[1]));
        scooter.rotation.y = Number(data.scooter[2]) || 0;
      }
      // The storyline: old saves simply start with no story yet
      if (data.story && typeof data.story === "object") {
        story.ch = Math.max(0, Math.min(5, Math.floor(Number(data.story.ch) || 0)));
        story.step = String(data.story.step || "");
        Object.assign(story.helpers, data.story.helpers || {});
        Object.assign(story.flags, data.story.flags || {});
        story.outfit = data.story.outfit === "dress" || data.story.outfit === "street" ? data.story.outfit : "";
      }
      renderQuest();
      for (const id in (data.closet || {})) if (CATALOG[id]) closet[id] = Math.max(1, Math.floor(data.closet[id]) || 1);
      for (const slot in (data.worn || {})) if (closet[data.worn[slot]]) worn[slot] = data.worn[slot];
      for (const id in (data.homeInv || {})) if (FURN[id]) homeInv[id] = Math.max(1, Math.floor(data.homeInv[id]) || 1);
      (data.placed || []).slice(0, 60).forEach((q) => {
        if (FURN[q.id]) placeFurniture(q.id, Number(q.x) || 0, Number(q.z) || 0, Number(q.rot) || 0, q.on);
      });
      applyMargotOutfit();
      npcs.forEach(applyNpcWear);
      dog.position.set(player.position.x + 1.6, 0, player.position.z + 1.0);
      renderHotbar();
      renderBag();
      renderWantedStars();
      toast(isNewSlot ? "Here we go, " + currentSlotName + "!" : "Welcome back! Game loaded");
      return true;
    }

    // ---- Title screen: pick a save slot, add a name, or delete a save ----
    const titleScreenEl = document.getElementById("titleScreen");
    const slotListEl = document.getElementById("slotList");
    let isNewSlot = false;
    function readSlotSummary(n) {
      try {
        const raw = localStorage.getItem(slotKey(n));
        if (!raw) return null;
        const d = JSON.parse(raw);
        if (!d || d.v !== 1) return null;
        return {
          name: String(d.name || "Player").slice(0, 20),
          day: Math.max(1, Math.floor(Number(d.day) || 1)),
          hour: Number(d.hour) || 9,
          coins: Math.max(0, Math.floor(Number(d.girlblox) || 0))
        };
      } catch (err) {
        return null;
      }
    }
    function fmtSlotHour(h) {
      const hr = Math.floor(h) % 24;
      const ap = hr >= 12 ? "pm" : "am";
      const hr12 = ((hr + 11) % 12) + 1;
      const mins = Math.round((h - Math.floor(h)) * 60);
      return hr12 + ":" + (mins < 10 ? "0" : "") + mins + ap;
    }
    function startSlot(n, nameForNew) {
      currentSlot = n;
      const existing = readSlotSummary(n);
      isNewSlot = !existing;
      if (existing) {
        currentSlotName = existing.name;
      } else {
        currentSlotName = String(nameForNew || "").trim().slice(0, 20) || "Player " + n;
        try {
          localStorage.setItem(slotKey(n), JSON.stringify({ v: 1, name: currentSlotName, day: 1, hour: 9, girlblox: 2000 }));
        } catch (err) {}
      }
      titleScreenEl.style.display = "none";
      loadGame();
      setPaused(false);
    }
    function renderTitleScreen() {
      slotListEl.innerHTML = "";
      for (let n = 1; n <= SAVE_SLOTS; n++) {
        const sum = readSlotSummary(n);
        const row = document.createElement("div");
        row.className = "slotRow";
        if (sum) {
          row.innerHTML =
            '<div class="slotInfo"><div class="slotName"></div>' +
            '<div class="slotMeta">Day ' + sum.day + ' &middot; ' + fmtSlotHour(sum.hour) + ' &middot; ' + sum.coins + ' Girlblox</div></div>' +
            '<div class="slotBtns"><button class="btn slotPlay">Play</button><button class="btn slotDelete">Delete</button></div>';
          row.querySelector(".slotName").textContent = sum.name;
          row.querySelector(".slotPlay").addEventListener("click", () => startSlot(n));
          const delBtn = row.querySelector(".slotDelete");
          delBtn.addEventListener("click", () => {
            if (delBtn.dataset.armed === "1") {
              try { localStorage.removeItem(slotKey(n)); } catch (err) {}
              renderTitleScreen();
            } else {
              delBtn.dataset.armed = "1";
              delBtn.textContent = "Really delete?";
              setTimeout(() => {
                if (delBtn.dataset.armed === "1") { delBtn.dataset.armed = "0"; delBtn.textContent = "Delete"; }
              }, 3000);
            }
          });
        } else {
          row.innerHTML =
            '<div class="slotInfo"><div class="slotName">Slot ' + n + ' &middot; Empty</div>' +
            '<input class="slotNameInput" type="text" maxlength="20" placeholder="Enter a name" /></div>' +
            '<div class="slotBtns"><button class="btn slotPlay">Start New Game</button></div>';
          const input = row.querySelector(".slotNameInput");
          row.querySelector(".slotPlay").addEventListener("click", () => startSlot(n, input.value));
          input.addEventListener("keydown", (e) => {
            e.stopPropagation();
            if (e.key === "Enter") startSlot(n, input.value);
          });
          input.addEventListener("keyup", (e) => e.stopPropagation());
        }
        slotListEl.appendChild(row);
      }
    }

    document.getElementById("saveBtn").addEventListener("click", () => saveGame(false));
    window.addEventListener("beforeunload", () => saveGame(true));
    let autosaveTimer = 0;

    let paused = true; // frozen on the title screen until a save slot is chosen
    const pauseMenu = document.getElementById("pauseMenu");
    function setPaused(v) {
      paused = v;
      pauseMenu.style.display = v ? "flex" : "none";
      for (const k in keys) keys[k] = false;
      if (v) {
        stopListening();
        if (window.speechSynthesis) speechSynthesis.cancel();
        if (document.pointerLockElement) document.exitPointerLock();
        saveGame(true);
      } else {
        clock.getDelta();
        newGameArmed = false;
        document.getElementById("newGameBtn").textContent = "New Game";
      }
    }
    let newGameArmed = false;
    document.getElementById("resumeBtn").addEventListener("click", () => setPaused(false));
    document.getElementById("pauseSaveBtn").addEventListener("click", () => saveGame(false));
    document.getElementById("pauseControlsBtn").addEventListener("click", () => {
      document.getElementById("pauseControlsBtn").textContent =
        controlsPanel.classList.contains("hidden") ? "Show Controls List" : "Hide Controls List";
    });
    document.getElementById("newGameBtn").addEventListener("click", (e) => {
      if (!newGameArmed) {
        newGameArmed = true;
        e.currentTarget.textContent = "Click again to erase your save";
        return;
      }
      try {
        localStorage.removeItem(slotKey(currentSlot));
      } catch (err) {}
      window.removeEventListener("beforeunload", saveGame);
      saveGame = function () { return false; };
      location.reload();
    });
    document.addEventListener("click", (e) => {
      const b = e.target.closest ? e.target.closest("button") : null;
      if (b) b.blur();
    });

    // ---- Sitting and sleeping ----
    let sitting = null;
    function standUp() {
      if (!sitting) return;
      const s = sitting;
      sitting = null;
      player.position.set(s.x + Math.cos(s.heading) * 1.3, s.y - 0.26, s.z - Math.sin(s.heading) * 1.3);
      velocity.set(0, 0, 0);
    }
    const fadeEl = document.getElementById("fade");
    function sleepInBed() {
      if (sleeping) return;
      if (!isBedtime()) {
        margotSay("I'm not sleepy yet. I'll come back at night.");
        return;
      }
      sleeping = true;
      margotSay("Night night, Winnie.", 2);
      fadeEl.style.opacity = "1";
      setTimeout(() => {
        advanceTime(((7 - dayHour) + 24) % 24);
        coins += 50;
        sendEveryoneHome();
        renderHotbar();
        fadeEl.style.opacity = "0";
        setTimeout(() => {
          sleeping = false;
          margotSay("Good morning! Dad left me 50 Girlblox. Best dad ever.", 5);
          dogHappy = 2.2;
        }, 700);
      }, 1300);
    }

    // ==================================================================
    // New neighbours' personalities
    // ==================================================================
    Object.assign(PERSONAS, {
      dotty: {
        greet: ["Hi Margot! I'm drawing spots on everything today.", "Hello! Do you like my dotty dress?"],
        name: ["I'm Dotty. Because I love dots!"],
        art: ["I love drawing. Spots, dots and more spots!", "I painted a picture of Winnie. She has extra spots now.", "I'm drawing our whole street. You're the one with the pink car."],
        dance: ["The dance studio is my favourite. I do the spotty shuffle!"],
        squishies: ["My favourite squishie is a ladybird. Because of the dots!"],
        colour: ["Any colour, as long as it has dots on it."],
        dog: ["Winnie has lovely patches. Nearly spots!"],
        asks: [{ q: "Do you like drawing?", yes: "Let's draw together one day!", no: "That's okay. I'll draw enough for both of us." }],
        chips: ["What are you drawing?", "Do you like dancing?"]
      },
      poppy: {
        greet: ["Hello Margot! Mind the flowers.", "Hi! I've just watered my poppies."],
        name: ["I'm Poppy, like the flower."],
        flowers: ["I planted poppies by my door. Obviously!", "Flowers make the whole street smell lovely.", "My sunflower is taller than Eve now."],
        bake: ["I baked fairy cakes this morning. With sprinkles!", "I bake cookies, but Coco's are still better."],
        food: ["Shall we get a hot chocolate at Coco's later?"],
        squishies: ["I've got a cupcake squishie that smells like vanilla."],
        animals: ["The squirrels keep digging up my bulbs. Cheeky things!"],
        asks: [{ q: "Do you like baking?", yes: "Come round and we'll make fairy cakes!", no: "You can be chief taster, then." }],
        chips: ["How is your garden?", "Do you like baking?"]
      },
      freya: {
        greet: ["Hey Margot! Race you to the café?", "Hi! I've just been playing football."],
        name: ["I'm Freya. Fastest runner on the street!"],
        sport: ["I scored three goals at football today!", "I want to get multi skills, like you did!", "I can run to the café in twenty seconds. I timed it."],
        dance: ["Dancing is basically sport with music. I love it."],
        school: ["PE is the best lesson at St John's. By miles."],
        homework: ["I do my homework after football. So, quite late."],
        squishies: ["I've got a football squishie. You can't kick it, though. I tried."],
        asks: [{ q: "Want to race to the café?", yes: "Ready, steady, go! I'll give you a head start.", no: "Scared you'll lose? Only joking!" }],
        chips: ["Do you like football?", "I got multi skills!"]
      },
      megan: {
        greet: ["Margot! Love the outfit.", "Hi! Have you been to Primarny today?"],
        name: ["I'm Megan. Fashion expert. Self-taught."],
        fashion: ["Primarny has new tops in. I want ALL of them.", "A handbag makes any outfit better. Fact.", "If you gave me a handbag, I'd carry it everywhere."],
        jewellery: ["Pandota bracelets are so sparkly. I'm saving up.", "If you ever give me earrings, I'll wear them forever."],
        colour: ["Pink and gold together. Perfect."],
        concert: ["I'm wearing my best outfit to your next concert."],
        squishies: ["I've got a handbag squishie. Two favourite things in one!"],
        compliment: ["Thank you! I picked it myself."],
        asks: [{ q: "Shall we go shopping at Primarny?", yes: "Yes! Say 'follow me' and I'll come.", no: "More bargains for me, then." }],
        chips: ["I like your outfit", "Do you like handbags?"]
      },
      eve: {
        greet: ["Hi Margot...", "Oh! Hello. I was watching the squirrels."],
        name: ["I'm Eve. I'm small, but I'm brave."],
        animals: ["There's a squirrel in that tree. I call him Nutty.", "I love the birds. They fly in circles over our street.", "The squirrels go up and down the trees all day."],
        dog: ["Winnie is my favourite. She's nearly as big as me!"],
        squishies: ["I keep a cat mochi in my pocket. It's tiny, like me."],
        school: ["I'm in the little class at St John's."],
        compliment: ["Thank you... that makes me happy.", "You like my hair? It's the longest in my class."],
        asks: [{ q: "Do you like squirrels?", yes: "Me too! They have such fluffy tails.", no: "Oh. But their tails are so fluffy..." }],
        chips: ["Do you like animals?", "I like your hair"]
      }
    });
    Object.assign(PERSONAS.stella, {
      neighbour: ["Too noisy. All of them."],
      creepy: ["I'm not scared of the creepy house. You go first, though.", "Those dolls are almost as pretty as mine. Almost."],
      dance: ["I have my own dance teacher. Obviously."],
      concert: ["A concert? I suppose I might come. To laugh."],
      fashion: ["Primarny? I only wear royal designers.", "That outfit is... brave."],
      jewellery: ["My tiara is real. Probably.", "If someone gave me a bracelet I wouldn't say no."],
      animals: ["The squirrels stole my sandwich once. I've never forgiven them."],
      sport: ["Princesses don't run."],
      art: ["I had my portrait painted. Twice."],
      flowers: ["My gardener does the flowers."],
      bake: ["My cook does the baking."]
    });


    // ---- Things the neighbours ask Margot, and things they natter about ----
    const FRIEND_ASKS = [
      { q: "When are you next staying at your dad and Holly's house?", any: ["Ooh, that'll be fun. Say hi to them from me!", "Lucky! I bet Holly makes nice dinners.", "You'll have to tell me all about it after."] },
      { q: "Where's your big sister Mabel today?", any: ["Tell her I said hi! She's so cool.", "Aw. I like Mabel. She always says hello.", "Big sisters are always busy, aren't they?"] },
      { q: "Are you excited about Christmas?", yes: "Me too! I can't wait. I've written my list already.", no: "What?! But... presents! And chocolate!", any: ["I'm SO excited. I've written my list already."] },
      { q: "Is KATSEYE still cool?", yes: "Good. I still like them too.", no: "Really? I'd better change my playlist.", any: ["I'll take your word for it. You know music best."] },
      { q: "Shall we organise a sleepover soon?", yes: "Yay! I'll bring my squishies and my sleeping bag.", no: "Okay. Maybe after Christmas?", any: ["Let's ask our mums and dads. It'll be brilliant."] },
      { q: "What are your favourite chocolates?", any: ["Good choice! Save one for me.", "Ooh, yum. I'd eat the whole box.", "I knew you'd say that. You've got great taste."] },
      { q: "Have you got an advent calendar? Is it a nice one?", yes: "Lucky! Is it a chocolate one? Those are the best.", no: "Oh no! You can share mine.", any: ["That sounds lovely. I open mine before breakfast."] },
      { q: "How are your chickens doing?", any: ["Aw, I love them. Give them a cuddle from me.", "Fresh eggs every day! You're so lucky.", "Does Winnie try to round them up?"] },
      { q: "Is it true you went to Chesterfield school for a day?", yes: "I can't believe it! And you saw Mabel's mate there? Amazing.", no: "Oh! Someone told me you did, and that you saw Mabel's mate.", any: ["Wow. A whole day at Chesterfield school. And you saw Mabel's mate!"] },
      { q: "What do you get on sweet shop Fridays?", any: ["Yum! I'd get exactly the same.", "Sweet shop Fridays are the best idea ever.", "Now I want sweets. Thanks, Margot!"] }
    ];
    const ADULT_ASKS = [FRIEND_ASKS[2], FRIEND_ASKS[5], FRIEND_ASKS[6], FRIEND_ASKS[7], FRIEND_ASKS[0]];
    const FRIEND_CHATTER = [
      "You're so cool because you like rap music.",
      "I still can't believe you're a singer.",
      "And you actually made your own video game! How?",
      "I'd love to play Roblox with you one day.",
      "One day we can swap squishies.",
      "Your dad's always telling you to put your rubbish in the bin, isn't he?",
      "I heard you drink your dad's Diet Cokes!",
      "Is your big brother Oli still annoying?",
      "You're so lucky you like sushi. I only like the rice.",
      "I think Winnie and your chickens are the best pets on the street.",
      "We should have a sleepover soon."
    ];
    ["olivia", "dotty", "poppy", "freya", "megan", "eve"].forEach((id) => {
      PERSONAS[id].asks = PERSONAS[id].asks.concat(FRIEND_ASKS);
      PERSONAS[id].chatter = FRIEND_CHATTER;
    });
    ["coco", "dyer"].forEach((id) => {
      PERSONAS[id].asks = PERSONAS[id].asks.concat(ADULT_ASKS);
      PERSONAS[id].chatter = [
        "You're the coolest customer I've got. All that rap music!",
        "I hear you're a singer now. Fancy that!",
        "And you made your own video game. Clever girl!",
        "Say hello to Winnie and the chickens for me.",
        "Your dad was in earlier. He said to put your rubbish in the bin!"
      ];
    });
    Object.assign(PERSONAS.olivia, {
      multiskills: ["You got multi skills, Margot! It's amazing. I told everyone at St John's.", "I'm so proud of you for getting multi skills.", "Multi skills! You're going to be brilliant at it."],
      school: ["St John's was good today. We had art, my favourite.", "Homework is boring, but at least you got multi skills. That's amazing!", "At St John's today everyone was talking about you getting multi skills!"]
    });
    Object.assign(PERSONAS.freya, {
      multiskills: ["You got multi skills! I'm trying out next. Any tips?", "Multi skills is so hard to get into. You're amazing."]
    });
    Object.assign(PERSONAS.eve, {
      chickens: ["I love your chickens. Can I feed them one day?", "Your chickens are my favourite. After the squirrels. And Winnie."]
    });
    Object.assign(PERSONAS.megan, {
      singer: ["A singer needs stage outfits. I'll be your stylist!"],
      christmas: ["I've asked for a handbag for Christmas. And another handbag."]
    });
    Object.assign(PERSONAS.stella, {
      multiskills: ["You got multi skills? ...Fine. That is quite good.", "Multi skills? I could do that. If I wanted to."],
      mabel: ["Your big sister Mabel is cooler than you. There, I said it.", "Where is Mabel? At least she has manners."],
      oli: ["Your brother Oli is annoying. On this, we agree."],
      chickens: ["Chickens? In a garden? How... rustic.", "Your chickens woke me up. I need my beauty sleep."],
      sushi: ["I liked sushi before it was popular."],
      coke: ["You drink your dad's Diet Cokes? I only drink sparkling elderflower."],
      sweets: ["Sweet shop Fridays? I have sweets every day. Obviously."],
      christmas: ["I'm getting a pony for Christmas. Probably two."],
      advent: ["My advent calendar has real jewels in it. Probably."],
      holly: ["When are you going to your dad and Holly's? It'll be nice and quiet here."],
      bin: ["Even I put my rubbish in the bin, Margot. Your dad is right."],
      singer: ["You, a singer? I'll bring earplugs. ...Fine. One earplug."],
      game: ["You made a video game? I'd better be the star of it."],
      katseye: ["KATSEYE? Better than rap, at least."],
      roblox: ["I only play Roblox on a gold-plated tablet."],
      sleepover: ["A sleepover? I'd need a four-poster bed. Have you got one?"],
      chesterfield: ["Chesterfield school? Never heard of it. Well, barely."],
      chocolate: ["I only eat chocolates shaped like crowns."],
      chatter: [
        "I suppose liking rap makes you a tiny bit cool. Tiny.",
        "I heard you made a video game. I'd better be in it.",
        "Your chickens are very loud, you know.",
        "Your dad's right about the bin, by the way.",
        "A singer AND multi skills? Stop showing off."
      ],
      asks: PERSONAS.stella.asks.concat([
        { q: "Are you excited about Christmas, then?", yes: "Hmph. Me too. Don't tell anyone.", no: "Good. More presents for me.", any: ["Whatever. I'm getting a pony."] },
        { q: "Is KATSEYE still cool, or have I missed something?", yes: "Fine. I'll allow it.", no: "I knew it before you did.", any: ["I'll decide what's cool, thank you."] }
      ])
    });

    // ==================================================================
    // PHASE 1: dialogue pack, friendship tiers, conversation memory,
    // context awareness, smart fallbacks and follower banter
    // ==================================================================
    // The first line in every list is the line from the dialogue pack, word for word.
    // The lines after it are extra variations in the same voice.
    const DIALOGUE_PACK = {
      olivia: {
        tiers: [
          ["Hiya Margot! Fancy a chat?", "Oh, hi Margot! Have you got a minute?", "Hello Margot! Is Winnie with you?"],
          ["Margot! I was literally just about to knock on yours.", "There you are! I saved you a go on my orange squishie.", "Margot! Perfect timing, I'm avoiding my spellings."],
          ["Best mate alert! Tell me everything that happened today.", "Margot! My actual best mate. Come here, I've got so much to tell you.", "Finally! I've been waiting all day to tell you something."]
        ],
        context: {
          outfit: ["Ooh, is that new from Primarny? You look like a proper pop star.", "New outfit! Give us a twirl, then."],
          bag: ["That handbag is lovely. Is there room in it for an orange squishie?"],
          jewellery: ["Ooh, sparkly! Is that from Pandota?"],
          car: ["You brought the pink convertible! Please say we're going for a spin.", "Was that you zooming up in the pink car? So cool."],
          winnie: ["Hello Winnie! Look at her little tail going!", "Winnie! Who's a good girl? You are!"],
          night: ["It's getting dark, Margot. Have you done your spellings yet? Because I definitely haven't.", "It's nearly bedtime and my spellings are still in my bag. Oops."]
        },
        threads: [
          {
            topic: "spellings", q: "Be honest, do you actually like doing spellings?",
            yes: "How?! Teach me your ways. I get halfway through and start squishing my orange bun.",
            no: "Thank goodness! Let's form an anti homework club right now.",
            open: "Fair point. Either way, a hot chocolate at Coco's fixes everything.",
            then: {
              q: "Okay, but what's the hardest word you've ever had to spell?", chips: ["Necessary", "Rhythm"],
              open: "Ooh, that's a tricky one. I'd need my orange squishie for that."
            }
          },
          {
            topic: "music", q: "If you could only listen to Eminem or Snoop Dogg for a whole year, who are you picking?", chips: ["Eminem", "Snoop Dogg"],
            open: "Solid choice. Nobody at St John's has better music taste than you.",
            then: {
              q: "Shall we make a playlist together for the walk to school?",
              yes: "Yes! You pick the songs and I'll bring the snacks.",
              no: "Fair enough. I'll just hum along to yours instead.",
              open: "Ha! Either way, you're in charge of the music."
            }
          }
        ],
        smart: [
          "Wait, tell me more about that! Oh, and did you see Dyer got new slow rising squishies in?",
          "Ha, I love that! Hey, shall we go to Coco's for a hot chocolate later?",
          "Ooh, hang on, say that again? Actually, wait, do you want to see my orange squishie?",
          "Really? You always know the most interesting things. What else happened today?"
        ],
        secrets: ["Okay, secret time. I hide my spellings under my orange squishie so I can't see them.", "Don't tell anyone, but I practise rapping in the mirror with a hairbrush."],
        special: ["You know you're my best mate on the whole street, don't you? Actually, the whole world.", "When you're a famous singer, I'm going to be in the front row with the biggest sign."],
        notYet: "A secret? We'll have to be even better friends first!",
        walk: ["{n}, isn't it brilliant walking with Margot?", "Best day ever! Better than spellings, anyway."]
      },
      stella: {
        tiers: [
          ["Oh. It's you, Margot. Try not to scuff my lawn.", "Margot. I suppose you want something.", "You again. Mind the roses, they're royal."],
          ["Back again? I suppose you're marginally less annoying than everyone else.", "Oh, it's Margot. You may approach.", "Hmph. I was almost hoping you'd come by. Almost."],
          ["Margot! Finally. Do you know how boring this street is without someone proper to talk to?", "Margot! About time. I've had nobody to show my tiara to all day.", "There you are. Don't tell the others, but you're my favourite visitor."]
        ],
        context: {
          outfit: ["That outfit is... actually not terrible. Don't let it go to your head.", "Hm. That colour almost suits you. Almost."],
          bag: ["A handbag? Mine has its own handbag."],
          jewellery: ["Is that from Pandota? Hmph. Mine is still sparklier. Probably.", "Sparkly. Not tiara sparkly, but sparkly."],
          car: ["A pink sports car? Please. My dad is ordering me a purple limousine with a chandelier.", "Did you have to park that pink thing where I can see it?"],
          winnie: ["Keep that adorable... I mean, keep that noisy dog off my flowers!", "That dog is looking at my tiara. Tell her it is not a toy."],
          night: ["A princess requires twelve hours of beauty sleep, Margot. Goodnight.", "It's dark, Margot. Princesses don't receive visitors after sunset."]
        },
        threads: [
          {
            topic: "towers", q: "Admit it, my house has the best towers on the entire street.",
            yes: "Obviously. You have eyes, at least.",
            no: "Jealousy is a very ugly colour on you, Margot.",
            open: "Whatever. I might let you visit the top tower one day. If you're lucky.",
            then: {
              q: "If I did let you up the top tower, would you promise not to touch anything?",
              yes: "Hmph. I'll think about it. Bring biscuits.",
              no: "Then you may wave at it from the pavement.",
              open: "That is not an answer, Margot. But I'll allow it."
            }
          },
          {
            topic: "rap", q: "Wait, what was that fast rap song you were humming earlier? Asking for a friend.", chips: ["It was Eminem", "Just a rap song"],
            open: "Eminem? Ugh, how dreadful. Definitely do not write the name down for me. Actually, maybe just whisper it.",
            then: {
              q: "Not that I care, but is it hard to rap that fast?",
              yes: "I thought so. Not that I've tried. Obviously.",
              no: "Then even I could do it. If I wanted to. Which I don't.",
              open: "Interesting. I mean, boring. Very boring."
            }
          }
        ],
        smart: [
          "How terribly fascinating. Now let's talk about something important, like my tiara.",
          "Yes, yes. Anyway, did you notice my towers look taller today? They aren't, but they look it.",
          "Fascinating, I'm sure. Have you seen what Olivia is wearing today? So much orange.",
          "I wasn't listening. Ask me about my tiara instead."
        ],
        secrets: ["If you tell anyone this, I'll deny it. I know every word to one rap song.", "Fine. A secret. Sometimes I wish somebody would knock on my door, that's all."],
        special: ["You're the only one who talks to me properly, Margot. Don't make it weird.", "If I ever hold a royal ball, you're invited. First on the list. Only on the list."],
        notYet: "A secret? Princesses don't share secrets with just anyone.",
        walk: ["{n}, do try to keep up. We're a royal procession now.", "I'm only here because I was bored. Obviously."]
      },
      coco: {
        tiers: [
          ["Hey hey, Margot! Pull up a chair, lovely.", "Hello, lovely! The kettle's on.", "Margot! Come in and get cosy, lovely."],
          ["♪ Margot's in the café, looking super classy! ♪ What can I get you?", "♪ Look who's back, right on track! ♪ The usual, lovely?", "Margot! I've saved you the comfy chair."],
          ["My favourite VIP is here! And Winnie too! Double trouble!", "♪ VIP, VIP, best customer you'll ever see! ♪", "My number one superstar! Sit down and tell Coco everything."]
        ],
        context: {
          outfit: ["Look at you shining! ♪ Fresh new fit, total hit! ♪", "Ooh, new outfit! You look a treat, lovely."],
          bag: ["Lovely handbag! Is there room for a cookie in there?"],
          jewellery: ["Ooh, look at that sparkle! Very fancy, lovely."],
          car: ["Was that your pink car I heard? ♪ Vroom vroom, make some room! ♪"],
          winnie: ["Who's the best girl on the street? Yes you are, Winnie! Here's a sneaky crumb.", "♪ Winnie in the house, quiet as a mouse! ♪ Well, nearly."],
          night: ["Late night hot chocolate? Best way to wind down before bed, lovely.", "Still up, lovely? One warm drink and then off to bed."]
        },
        threads: [
          {
            topic: "rap", q: "Want to hear my brand new coffee shop rap?", favour: true,
            yes: "♪ Froth on the top, never gonna stop, Margot and Winnie at the number one shop! ♪",
            no: "Saving it for your concert then, superstar!",
            open: "I'll take that as a maybe, lovely!",
            then: {
              q: "Shall I write one about your concert next?",
              yes: "♪ Margot on the stage, all the rage! ♪ There, that's the first line done.",
              no: "Fair enough. I'll stick to rapping about cookies.",
              open: "Leave it with me, lovely. I rhyme best when I'm frothing milk."
            }
          },
          {
            topic: "singing", q: "How are you feeling about your big singing career, lovely?", chips: ["Excited!", "A bit nervous"],
            open: "You've got the voice and the confidence. Just have fun up there and the crowd will love you.",
            then: {
              q: "Do you get butterflies before you sing?",
              yes: "That's normal, lovely. Butterflies mean you care. Hot chocolate helps.",
              no: "Fearless! That's my girl.",
              open: "Whatever you feel, lovely, there's a seat and a cookie here afterwards."
            }
          }
        ],
        smart: [
          "Ooh, I love a good natter! Speaking of which, the cookies just came out of the oven.",
          "Is that right, lovely? Now, have you seen the new stripes on my awning?",
          "Ooh, tell me more while I froth this milk. How's Winnie today?",
          "♪ Chat, chat, fancy that! ♪ Now, hot chocolate or mocha?"
        ],
        secrets: ["Between you and me, lovely, the secret in my hot chocolate is a tiny pinch of cinnamon.", "Don't tell Dyer, but I practise my raps on the coffee machine before we open."],
        special: ["There's always a seat here for you, lovely. And a crumb for Winnie.", "When you're famous, I'm naming a drink after you. The Margot Mocha!"],
        notYet: "A secret, lovely? Pop by a few more times and I might share one."
      },
      dyer: {
        tiers: [
          ["Welcome to Squish Squish, Margot. Feel free to browse.", "Good day, Margot. Gentle squeezes only, please.", "Hello, Margot. The shelves are freshly stocked."],
          ["Ah, a true collector returns! The new stock is wonderfully slow rising today.", "Margot, welcome back. I've just lined up the mochi by softness.", "Ah, Margot. A collector with a careful squeeze. Do come in."],
          ["Margot! I kept the squishiest panda bun behind the counter just in case you popped in.", "Margot! My best customer. I saved you first squeeze of the new delivery.", "There she is. Squish Squish feels complete when you're in."]
        ],
        context: {
          outfit: ["Very smart today, Margot. Matches the pastel shelf nicely.", "A fine outfit, Margot. It would go well with the strawberry range."],
          jewellery: ["That sparkle is splendid. Almost as shiny as a glazed doughnut squishie."],
          winnie: ["Hello Winnie. Remember our agreement, sniffing is fine, chewing is strictly forbidden.", "Good day, Winnie. The bottom shelf is not a snack bar."],
          night: ["Out late, Margot? Squishies rise slower in the cool evening air, you know."],
          tip: [
            "Today's tip: never leave a scented squishie in direct sunlight, it loses its peach smell.",
            "Today's tip: gentle squishes keep the paint smooth for years.",
            "Today's tip: store your squishies side by side, never stacked, or they lose their shape.",
            "Today's tip: a slow squeeze and a slow release. Never rush good foam."
          ]
        },
        threads: [
          {
            topic: "foam", q: "Do you prefer a five second slow rise or a ten second slow rise?", chips: ["Five seconds", "Ten seconds"],
            open: "Spoken like a real expert. Most people don't appreciate good foam density.",
            then: {
              q: "And do you squeeze from the top or from the sides?", chips: ["From the top", "From the sides"],
              open: "Interesting technique. I shall write that in my foam notebook."
            }
          },
          {
            topic: "stella", q: "Did Stella tell you she squeezed my jumbo unicorn with both hands?",
            yes: "I knew it! I had to give it a twenty minute rest on the top shelf.",
            no: "It was a close call, Margot. Very stressful afternoon.",
            open: "I see. Well, the unicorn has recovered, thankfully.",
            then: {
              q: "Would you have a quiet word with her about gentle squeezing?", favour: true,
              yes: "Thank you, Margot. The unicorn and I are most grateful.",
              no: "Understandable. She is rather fierce. I shall put up a polite sign.",
              open: "Quite. Perhaps a polite sign by the jumbo shelf will do."
            }
          }
        ],
        smart: [
          "Fascinating! Now, if you'll excuse me, I need to check the recovery time on the doughnuts.",
          "Indeed. That reminds me, the panda buns need turning.",
          "Hm, quite so. Have you felt the new mochi? Remarkable stretch.",
          "Is that so? Tell me, which squishie are you saving up for?"
        ],
        secrets: ["In confidence, Margot: I name every squishie before it goes on the shelf.", "A secret? The panda bun behind the counter is called Gerald. He is not for sale."],
        special: ["Few people understand foam the way you do, Margot. It's an honour.", "One day I might need an assistant. Someone with a gentle squeeze. Just a thought."],
        notYet: "Secrets are like squishies, Margot. They need time. Do visit again."
      },
      dotty: {
        tiers: [
          ["Hi Margot! Careful, I've got red paint on my sleeves again.", "Hello Margot! Mind the easel, the paint's still wet.", "Hi! Ooh, I think I've got a dot on my nose."],
          ["Stand still for two seconds! The light on your hair is brilliant for a sketch.", "Margot! Don't move. Actually, move a bit. Perfect!", "Hiya! I mixed a new pink today and it made me think of you."],
          ["My favourite model is here! I'm painting a giant mural of our street.", "My best model! Winnie can be in it too, obviously.", "Margot! Come and see, I've painted you right in the middle of the mural."]
        ],
        context: {
          outfit: ["Love it! It only needs about forty more polka dots and it's a masterpiece.", "Ooh, lovely colours! May I add a few dots? Tiny ones?"],
          bag: ["That handbag would look brilliant with a spotty ribbon on it."],
          car: ["Can I paint white polka dots on your pink car? Please? Just a few!", "Your car is the pinkest thing I've ever seen. I need that exact paint."],
          winnie: ["Winnie! Hold still so I can count your patches. I'm adding three extra spots for artistic flair.", "Winnie, stay just like that! Oh. She moved. I'll paint her blurry."],
          night: ["The stars are basically polka dots in the sky. Best time of the day!"]
        },
        threads: [
          {
            topic: "sky", q: "If you could paint the whole sky a different colour, what would you pick?", chips: ["Pink!", "Purple"],
            open: "Brilliant! With giant yellow spots instead of clouds, obviously.",
            then: {
              q: "And what colour should I paint the clouds over Stella's towers?", chips: ["Orange", "Spotty!"],
              open: "Ha! She'll never notice. Well, she will. But it'll be art."
            }
          },
          {
            topic: "mural", q: "Shall I paint you and Winnie into my street mural?", favour: true,
            yes: "Hooray! Winnie gets three extra spots, obviously.",
            no: "Too late, I've already sketched your hair!",
            open: "I'll take that as a yes. Artists are allowed."
          }
        ],
        smart: [
          "Ooh, that gives me an idea for a painting! Everything looks better with dots.",
          "Ooh, hold that thought. What colour would you say that is?",
          "Brilliant! Did you see my chalk dots on the pavement outside the café?",
          "That's given me goosebumps. The spotty kind. What shall I paint next?"
        ],
        secrets: ["Secret: I once painted a tiny dot on Stella's gate and she still hasn't noticed.", "Don't tell, but there's a hidden ladybird in every picture I paint."],
        special: ["You're my favourite person to paint, Margot. You never sit still, and I love it.", "When you're famous, can I paint your album cover? With dots?"],
        notYet: "A secret? I only tell those to my very best models!",
        walk: ["{n}, hold still a second, I'm sketching you as we walk!", "Only if I can add a few dots to it!"]
      },
      poppy: {
        tiers: [
          ["Hello Margot! Sorry about the mud on my hands, I've been repotting.", "Hello Margot! Mind the wheelbarrow.", "Oh, hello! Excuse the soil, I've been planting bulbs."],
          ["Hiya! I've got fairy cakes cooling on the windowsill if you're hungry.", "Hello, Margot! The kettle's on and the cakes are nearly cool.", "Hiya! Come and smell the sweet peas, they're gorgeous today."],
          ["Margot! My sunflowers grew another inch overnight, come and look!", "Margot! You're just in time, the first strawberry has turned red!", "There you are! I've saved you the fairy cake with the most sprinkles."]
        ],
        context: {
          outfit: ["What a pretty outfit! You look like one of my flowers."],
          car: ["Lovely car! Mind my verge when you park, there are crocuses under there."],
          winnie: ["Hello Winnie! Please don't dig up my tulips, there's a good girl.", "Winnie, the flowerbed is not a bed. Good girl, off you come."],
          night: ["The flowers have all closed up for the night. Time we did the same."],
          chickens: ["If your chickens laid any spare eggs this morning, I'll happily bake you a batch of cupcakes!", "How are your chickens this morning? Fresh eggs make the fluffiest sponge."]
        },
        threads: [
          {
            topic: "squirrels", q: "Have you seen those cheeky squirrels near my flowerbeds today?",
            yes: "I knew it! They've got a proper little heist going on.",
            no: "Good. Maybe they've finally decided to leave my bulbs alone.",
            open: "Hmm. I shall keep my eyes peeled, then.",
            then: {
              q: "Do you think I should leave them a few nuts so they leave my bulbs alone?",
              yes: "A peace offering. Good thinking, I'll put some out by the tree.",
              no: "You're right. Give them a nut and they'll want the whole garden.",
              open: "Perhaps. I'll ask Eve, she speaks fluent squirrel."
            }
          },
          {
            topic: "garden", q: "Would you like to help me water the sunflowers one day?", favour: true,
            yes: "Lovely! I'll find you the little watering can.",
            no: "No bother. They'll keep until you fancy it.",
            open: "Whenever suits you, Margot. The sunflowers aren't going anywhere."
          }
        ],
        smart: [
          "Bless you! Now, where did I put my watering can?",
          "Oh, lovely! Now, do these look like weeds or flowers to you?",
          "Is that so? That reminds me, the fairy cakes need icing.",
          "How nice! Have you seen how tall my sunflowers are getting?"
        ],
        secrets: ["Shh. I talk to my sunflowers. They grow better when you tell them the gossip.", "Secret: I leave a few berries out for the squirrels. Don't tell them I said so."],
        special: ["I've planted a pink rose and named it after you. The Margot.", "You're welcome in my garden any time, Margot. Muddy boots and all."],
        notYet: "A secret? Gardens and friendships both take time, Margot!",
        walk: ["{n}, mind the daisies on the verge, won't you?", "Lovely day for a walk, isn't it?"]
      },
      freya: {
        tiers: [
          ["Hey Margot! I just ran to the café and back in forty seconds.", "Hi Margot! Can't stop long, I'm mid warm up.", "Hey! Want to see how many keepy uppies I can do?"],
          ["Ready for a warm up? My legs don't like standing still!", "Margot! Stretch with me, I've got football later.", "Hey, you! Fancy a jog to the lamp post?"],
          ["Multi skills legend! Give me your top training tip.", "There's my training partner! What are we practising today?", "Margot! Multi skills champion of the street. High five!"]
        ],
        context: {
          outfit: ["Nice outfit! Can you run in it, though? That's the real test."],
          car: ["Your pink car is fast, Margot, I'll give you that. Still reckon I could beat you to the corner on foot!", "Nice parking! I ran alongside you for a bit. Did you see me?"],
          winnie: ["Winnie! Fastest dog on the street. Want to race, girl?"],
          night: ["It's getting dark. One more lap and then I'm going in, promise."],
          dance: ["Have you beaten my score at the Dance Studio yet? It's basically cardio with better tunes.", "I heard about your dance score. Not bad! Mine's still better. Probably."]
        },
        threads: [
          {
            topic: "race", q: "Quick, race me to the lamp post and back?", favour: true,
            yes: "Yes! On three... one, two, three, GO!",
            no: "Saving your energy for the concert stage? Smart move.",
            open: "I'll take that as a maybe. My legs are ready when you are.",
            then: {
              q: "Okay, be honest, who's faster, me or Winnie?", chips: ["You!", "Winnie, sorry"],
              open: "Ha! Fair. Winnie has got four legs, to be fair."
            }
          },
          {
            topic: "multiskills", q: "What's your best event at multi skills?", chips: ["Running", "Throwing"],
            open: "Nice! I'm adding that to my training plan."
          }
        ],
        smart: [
          "Ha, love it! Anyway, I'm trying to hit ten thousand steps before tea.",
          "Good one! Hey, have you seen my football? I think it rolled near the hedge.",
          "Ha! Right, quick question, star jumps or sprints?",
          "Love that. Did you hear the Dance Studio has new tunes?"
        ],
        secrets: ["Secret: I came last in a race once. I cried, then I trained for a month.", "Don't tell, but I sleep with my football at the end of my bed."],
        special: ["If I ever captain a team, you're my first pick. Every time.", "You make me want to train harder, Margot. In a good way."],
        notYet: "A secret? You'll have to keep up with me a bit longer first!",
        walk: ["{n}, bet I can hop the whole way there!", "Race you there, then!"]
      },
      megan: {
        tiers: [
          ["Margot! Give me a twirl, let's see what we're working with today.", "Margot! Stand in the light, let me see the look.", "Hello, you! What are we wearing today, then?"],
          ["Darling, you're just in time. Primarny has the cutest new colours in.", "Margot, darling! I've been sketching outfits for you all morning.", "Perfect timing! I need a second opinion on a colour."],
          ["There's my favourite client! Tour stylist Megan reporting for duty.", "My star client! I've got three looks planned for your next gig.", "Margot! Stylist to the stars, at your service."]
        ],
        context: {
          outfit: ["Ten out of ten! Absolute perfection. The street is your catwalk.", "Stop it. That outfit. I'm giving it eleven out of ten."],
          bag: ["That handbag ties the whole look together. I'm officially obsessed.", "A handbag AND a look? You're spoiling me."],
          jewellery: ["Pandota! Oh, the sparkle! You understand accessories, Margot.", "The sparkle! That's the finishing touch, that is."],
          car: ["Arriving in a pink convertible? Now that's an entrance."],
          winnie: ["Winnie needs a little bow to match your look. I'm just saying."],
          night: ["Evening wear only after dark, Margot. Those are the rules."]
        },
        threads: [
          {
            topic: "gig outfit", q: "For your next big gig, are we thinking sparkly dress or cool streetwear?", chips: ["Sparkly dress", "Cool streetwear"],
            open: "Genius! We'll add a tiara or a bracelet and the fans will lose their minds.",
            then: {
              q: "And shoes, are we thinking boots or trainers?", chips: ["Boots", "Trainers"],
              open: "Yes! Perfect. I'm writing it in my style book right now."
            }
          },
          {
            topic: "styling", q: "Would you let me style your whole wardrobe one day?", favour: true,
            yes: "Dream come true! Clear a whole afternoon, darling.",
            no: "The offer stands, darling. Fashion waits for no one.",
            open: "I'll pencil you in, darling. In glitter pen."
          }
        ],
        smart: [
          "Totally agree. Also, remind me to drag you to Primarny later.",
          "Mm, yes. Now, be honest, is pink and gold too much? Trick question, it's never too much.",
          "Love that for you. Have you seen the window at Primarny this week?",
          "Interesting! And what would you wear for that?"
        ],
        secrets: ["Secret: I once wore odd socks all day and told everyone it was fashion.", "Don't tell, but I practise my catwalk walk in the hallway every morning."],
        special: ["When you go on tour, I'm coming with you. Outfits packed and colour coded.", "You're my muse, Margot. That's a fashion word for favourite."],
        notYet: "A style secret? Those are for my very best clients, darling!",
        walk: ["{n}, we really should coordinate our outfits next time.", "Noted. I'm judging everybody's shoes, by the way."]
      },
      eve: {
        tiers: [
          ["Hi Margot... shh, there's a robin on that branch.", "Oh... hi Margot. I was counting sparrows.", "Hello... mind the snail by your foot."],
          ["Hello! Nutty the squirrel waved at me earlier.", "Hi Margot! The robin came back. I think he likes you.", "Hello! I found a feather. Do you want to see?"],
          ["Margot! I saved you the best birdwatching spot by the park.", "Margot! Nutty did a flip and I wanted you to see it.", "You're here! I've been saving a squirrel fact just for you."]
        ],
        context: {
          outfit: ["You look nice. Like a kingfisher. That's the prettiest bird."],
          car: ["Your car is loud, but the birds don't mind. I checked."],
          winnie: ["Hi Winnie. We're practically the same height, so we're in the same club.", "Winnie doesn't chase the squirrels when I ask nicely. She's a good listener."],
          night: ["The owls come out now. If you're quiet you can hear them."],
          creepy: ["Everyone's scared of the Creepy House, but the ghosts are just loud. I think they're lonely.", "I'd go in the Creepy House with you. I'm small, so the ghosts don't notice me."]
        },
        threads: [
          {
            topic: "birds", q: "Do you want to know what I named the blue bird that circles our street?",
            yes: "Captain Flap. He likes sitting on Coco's awning.",
            no: "Okay, I'll keep it a secret between me and Winnie.",
            open: "I'll tell you when you're ready. It's a good name.",
            then: {
              q: "Do you want to help me name the robin too?", favour: true,
              yes: "Yay. I was thinking Mr Buttons.",
              no: "That's okay. He might already have a name in bird language.",
              open: "I'll write that one down in my bird book."
            }
          },
          {
            topic: "squirrels", q: "Do you think squirrels have best friends?",
            yes: "Me too. Nutty's best friend is definitely me.",
            no: "Oh. I think Nutty would disagree.",
            open: "Mm. I'll ask Nutty and let you know."
          }
        ],
        smart: [
          "Mm, that's nice. Look, a squirrel just ran up that tree!",
          "Oh... shh, listen. Can you hear the blackbird?",
          "That's nice, Margot. Do you think birds have favourite trees?",
          "Mm. Did you know squirrels remember where they hide things? Mostly."
        ],
        secrets: ["Secret... I'm not scared of anything. Except balloons. Don't tell.", "I gave every bird on our street a name. There are fourteen."],
        special: ["You're the only one who waits quietly with me. The birds like you for it.", "When I'm tall, I'm still going to be your friend. I checked with Nutty."],
        notYet: "A secret... maybe when I know you a bit better.",
        walk: ["{n}, look, a wagtail! By the kerb.", "Shh... you'll scare the birds."]
      }
    };

    // Wire the pack into PERSONAS
    function markThread(node, topic) {
      node.thread = true;
      node.topic = node.topic || topic;
      if (node.then) markThread(node.then, node.topic);
    }
    Object.keys(DIALOGUE_PACK).forEach((id) => {
      Object.assign(PERSONAS[id], DIALOGUE_PACK[id]);
      PERSONAS[id].threads.forEach((th) => markThread(th, th.topic));
    });

    // Two line exchanges between followers. The first four are the dialogue pack's own.
    const BANTER = {
      "olivia+stella": [[["stella", "Olivia, must you bounce when you walk? It's exhausting to watch."], ["olivia", "Sorry Stella! I just had a hot chocolate and I'm really happy!"]]],
      "eve+poppy": [[["poppy", "Eve, please tell your friend Nutty to stop pinching my berries."], ["eve", "He says he's only borrowing them for winter, Poppy."]]],
      "freya+megan": [[["megan", "Freya, you cannot wear football boots to a pop concert."], ["freya", "Watch me! Best grip on the dance floor."]]],
      "dotty+stella": [[["dotty", "Stella, your purple dress would look amazing with bright yellow spots."], ["stella", "Come near my dress with that paintbrush and you're banished."]]],
      "freya+olivia": [[["freya", "Olivia, race you to the next lamp post!"], ["olivia", "Only if we can stop for a hot chocolate at the finish line."]]],
      "eve+olivia": [[["olivia", "Eve, do squirrels have to do spellings?"], ["eve", "No. That's why they're so happy."]]],
      "dotty+megan": [[["megan", "Dotty, there's paint on your sleeve. Again."], ["dotty", "It's not paint, it's fashion. You said so yourself!"]]],
      "freya+poppy": [[["poppy", "Freya, please don't jog through my flowerbed."], ["freya", "I jumped right over it! That's hurdles practice."]]],
      "eve+stella": [[["stella", "Eve, your squirrel friend is staring at my tiara."], ["eve", "He thinks it's a very shiny acorn."]]],
      "megan+stella": [[["megan", "Stella, that tiara would really pop with a statement necklace."], ["stella", "My tiara needs no help. But... which necklace?"]]],
      "megan+olivia": [[["megan", "Olivia, have you ever thought about wearing a colour that isn't orange?"], ["olivia", "Yes. Once. It was awful."]]],
      "dotty+poppy": [[["dotty", "Poppy, can I paint spots on your sunflowers?"], ["poppy", "They've already got bees, Dotty. That's spots enough."]]],
      "eve+freya": [[["freya", "Eve, keep up! Do you want a piggyback?"], ["eve", "No thank you. I'm small, but my legs are fast."]]],
      "freya+stella": [[["stella", "Freya, must you jog on the spot? You're making me dizzy."], ["freya", "Join in, Stella! Princesses need cardio too."]]],
      "poppy+stella": [[["stella", "Poppy, your garden is almost as nice as mine. Almost."], ["poppy", "Thank you, Stella. I'll bring you some sweet peas."]]],
      "dotty+olivia": [[["dotty", "Olivia, your orange top is crying out for purple dots."], ["olivia", "Like sprinkles on a squishie? Ooh, maybe!"]]]
    };

    // ---- Friendship tiers ----
    const TIER_NAMES = ["Acquaintance", "Good Friend", "Best Mate"];
    social.chatPts = {};    // part way towards the next friendship point, per neighbour
    social.chatDay = {};    // { id: { d: day, n: chat points earned that day } }
    social.favourDay = {};  // the day Margot last did each neighbour a favour
    const CHAT_PTS_PER_FRIEND = 4;
    const CHAT_PTS_PER_DAY = 8;
    function friendTier(npc) {
      const n = social.friends[npc.id] || 0;
      return n >= 5 ? 2 : n >= 2 ? 1 : 0;
    }
    function addChatPoints(npc, n) {
      if (!n || !PERSONAS[npc.id]) return;
      const id = npc.id;
      let day = social.chatDay[id];
      if (!day || day.d !== dayCount) day = social.chatDay[id] = { d: dayCount, n: 0 };
      n = Math.min(n, CHAT_PTS_PER_DAY - day.n);
      if (n <= 0) return;
      day.n += n;
      let pts = (Number(social.chatPts[id]) || 0) + n;
      while (pts >= CHAT_PTS_PER_FRIEND) {
        pts -= CHAT_PTS_PER_FRIEND;
        social.friends[id] = (social.friends[id] || 0) + 1;
      }
      social.chatPts[id] = pts;
    }
    function doFavour(npc) {
      if (social.favourDay[npc.id] === dayCount) return;
      social.favourDay[npc.id] = dayCount;
      social.friends[npc.id] = (social.friends[npc.id] || 0) + 1;
      spawnHeart(npc.group.position.x, npc.group.position.y + 4.2 * (npc.size || 1), npc.group.position.z);
    }
    const tierTagEl = document.getElementById("tierTag");
    function renderTier() {
      if (!talkingTo || !PERSONAS[talkingTo.id]) {
        tierTagEl.style.display = "none";
        return;
      }
      const t = friendTier(talkingTo);
      tierTagEl.textContent = talkingTo.name + " · " + TIER_NAMES[t] + " " + "♥♥♥".slice(0, t + 1) + "♡♡".slice(0, 2 - t);
      tierTagEl.style.display = "block";
    }
    function tierCheck(npc, before) {
      const now = friendTier(npc);
      if (now > before) {
        toast(now === 2 ? npc.name + " is now your Best Mate!" : npc.name + " is now a Good Friend!");
        spawnHeart(npc.group.position.x, npc.group.position.y + 4.6 * (npc.size || 1), npc.group.position.z);
      }
      renderTier();
    }

    // ---- Picking lines ----
    // Pack lines are used in order, so the pack's own line always comes first
    function packLine(npc, key, list) {
      npc.mem = npc.mem || {};
      const k = "_p_" + key;
      const i = npc.mem[k] || 0;
      npc.mem[k] = i + 1;
      return list[i % list.length];
    }
    function tierGreeting(npc) {
      const p = PERSONAS[npc.id];
      if (!p.tiers) return pickLine(npc, "greet", personaLines(npc, "greet"));
      const t = friendTier(npc);
      return packLine(npc, "tier" + t, p.tiers[t]);
    }

    // ---- Context awareness ----
    let lastCarExitAt = -999;
    let lastCreepyAt = -999;
    let dlgWasDriving = false;
    let lessonActive = false;      // Phase 5: true while a school lesson is on
    function storyContextLine(npc) {
      return storyLineFor(npc);    // lines about the current storyline chapter go first
    }
    const WEAR_CLOTHES = ["dress", "top", "bottom", "shoes"];
    const WEAR_JEWELS = ["bracelet", "earrings", "necklace", "tiara"];
    function isWearing(slots) {
      for (let i = 0; i < slots.length; i++) {
        const id = worn[slots[i]];
        if (id && closet[id] && CATALOG[id]) return true;
      }
      return false;
    }
    function contextApplies(kind, npc) {
      const g = npc.group.position;
      switch (kind) {
        case "outfit": return isWearing(WEAR_CLOTHES);
        case "bag": return isWearing(["bag"]);
        case "jewellery": return isWearing(WEAR_JEWELS);
        case "car": return !driving && dogTime - lastCarExitAt < 90 && Math.hypot(car.position.x - g.x, car.position.z - g.z) < 32;
        case "winnie": return !dogRiding && Math.hypot(dog.position.x - g.x, dog.position.z - g.z) < 10;
        case "night": return isNight;
        case "chickens": return dayHour >= 6 && dayHour < 11;
        case "dance": return !isNight && (social.danceBest || 0) > 0;
        case "creepy": return dogTime - lastCreepyAt < 300 || Math.hypot(CREEPY_X - g.x, creepy.zf(7) - g.z) < 30;
        case "tip": return npc.tipDay !== dayCount;
      }
      return false;
    }
    // Priority: what Margot is wearing, the car, Winnie, the time of day, then smaller things
    const CONTEXT_ORDER = ["outfit", "bag", "jewellery", "car", "winnie", "night", "chickens", "dance", "creepy", "tip"];
    const CONTEXT_GAP = 60;        // seconds before the same neighbour makes another remark
    const CONTEXT_REPEAT = 240;    // seconds before the same kind of remark comes round again
    function contextLine(npc) {
      const p = PERSONAS[npc.id];
      if (!p || !p.context) return null;
      const hype = cuddlesLine(npc);
      if (hype) return hype;
      const story = storyContextLine(npc);
      if (story) return story;
      npc.ctx = npc.ctx || { next: 0, kind: {} };
      if (dogTime < npc.ctx.next) return null;
      for (let i = 0; i < CONTEXT_ORDER.length; i++) {
        const kind = CONTEXT_ORDER[i];
        const list = p.context[kind];
        if (!list || dogTime < (npc.ctx.kind[kind] || 0) || !contextApplies(kind, npc)) continue;
        npc.ctx.kind[kind] = dogTime + CONTEXT_REPEAT;
        npc.ctx.next = dogTime + CONTEXT_GAP;
        if (kind === "tip") {
          npc.tipDay = dayCount;
          return list[dayCount % list.length];
        }
        return packLine(npc, "ctx_" + kind, list);
      }
      return null;
    }
    function openingLine(npc) {
      const hello = tierGreeting(npc);
      const extra = contextLine(npc);
      return extra ? hello + " " + extra : hello;
    }

    // ---- Conversation threads: a question, an answer, a follow up, then moving on ----
    const YES_RE = /^(yes|yeah|yep|yup|sure|ok|okay|of course|course|definitely|absolutely|obviously|totally|always|i do|i did|i have|i would|i will|i am|me too|go on|please)\b/;
    const NO_RE = /^(no|nope|nah|not really|not today|never|i don't|i dont|i didn't|i haven't|i wouldn't|i'm not|no way|no thanks|no thank you)\b/;
    function answerKind(text) {
      if (YES_RE.test(text)) return "yes";
      if (NO_RE.test(text)) return "no";
      return "open";
    }
    function nextThread(npc) {
      const list = PERSONAS[npc.id].threads;
      if (!list) return null;
      npc.asked = npc.asked || {};
      for (let i = 0; i < list.length; i++) {
        const idx = ((npc.threadIdx || 0) + i) % list.length;
        if (!npc.asked[idx]) {
          npc.asked[idx] = true;
          npc.threadIdx = idx + 1;
          return list[idx];
        }
      }
      return null;
    }
    function beginThread(npc, node) {
      npc.pending = node;
      npc.topic = node.topic;
      npc.turns = 1;
      return node.q;
    }
    function clearThread(npc) {
      npc.pending = null;
      npc.topic = null;
      npc.turns = 0;
    }
    // Margot has just answered a pack question. Returns null if she changed the subject.
    function threadReply(npc, node, text) {
      const kind = answerKind(text);
      const changedSubject = /\b(bye|goodbye|see you|gotta go|got to go)\b/.test(text) || (kind === "open" && /\?\s*$/.test(text));
      if (changedSubject) {
        clearThread(npc);
        return null;
      }
      let reply = node[kind] || node.open || node.yes || node.no;
      if (node.favour && kind === "yes") doFavour(npc);
      npc.earn = 2;
      npc.turns = (npc.turns || 1) + 1;
      if (node.then && npc.turns <= 2) {
        reply += " " + node.then.q;
        npc.pending = node.then;
      } else clearThread(npc);
      return reply;
    }
    function askSomething(npc) {
      const p = PERSONAS[npc.id];
      const node = nextThread(npc);
      if (node) return beginThread(npc, node);
      if (p.asks) {
        const ask = pickLine(npc, "_ask", p.asks);
        npc.pending = ask;
        return ask.q;
      }
      return null;
    }
    function secretLine(npc) {
      const p = PERSONAS[npc.id];
      const t = friendTier(npc);
      if (t < 1) return p.notYet;
      if (t === 2 && npc.secretTold) {
        npc.secretTold = false;
        return packLine(npc, "special", p.special);
      }
      npc.secretTold = true;
      return packLine(npc, "secret", p.secrets);
    }
    function tipLine(npc) {
      const list = PERSONAS[npc.id].context.tip;
      npc.tipDay = dayCount;
      return list[dayCount % list.length];
    }

    // ---- Follower banter ----
    let banterTimer = 30 + Math.random() * 15;
    let banterNext = null;         // the second line, waiting its turn
    let lastBanterPair = "";
    let lastBanterKey = "";
    const banterCount = {};
    const banterWalkers = [];
    function banterBlocked() {
      return !!talkingTo || shopOpen || !!gig || !!dance || sleeping || lessonActive || driving || !!sitting || wardrobeOpen || listening;
    }
    function banterSay(npc, text) {
      npcSay(npc, text, 4.6);
      logChat(npc.name, text);
    }
    function pairKey(a, b) {
      return a.id < b.id ? a.id + "+" + b.id : b.id + "+" + a.id;
    }
    function startBanter() {
      // Every pair of followers who are walking close to Margot
      const pairs = [];
      for (let i = 0; i < banterWalkers.length; i++) {
        for (let j = i + 1; j < banterWalkers.length; j++) pairs.push([banterWalkers[i], banterWalkers[j]]);
      }
      if (!pairs.length) return false;
      let pool = pairs.filter((pr) => pairKey(pr[0], pr[1]) !== lastBanterPair);
      if (!pool.length) pool = pairs;
      const pr = pool[Math.floor(Math.random() * pool.length)];
      const key = pairKey(pr[0], pr[1]);
      const byId = {};
      byId[pr[0].id] = pr[0];
      byId[pr[1].id] = pr[1];
      // Their own exchanges first, then two general ones (each of them starting once)
      const options = (BANTER[key] || []).map((ex, i) => ({ k: key + "#" + i, lines: ex }));
      [[pr[0], pr[1]], [pr[1], pr[0]]].forEach(([a, b], i) => {
        const wa = PERSONAS[a.id].walk, wb = PERSONAS[b.id].walk;
        if (wa && wb) options.push({ k: key + "#g" + i, lines: [[a.id, wa[0].replace("{n}", b.name)], [b.id, wb[1]]] });
      });
      if (!options.length) return false;
      const n = banterCount[key] || 0;
      let pick = options[n % options.length];
      if (pick.k === lastBanterKey && options.length > 1) pick = options[(n + 1) % options.length];
      banterCount[key] = n + 1;
      lastBanterPair = key;
      lastBanterKey = pick.k;
      banterSay(byId[pick.lines[0][0]], pick.lines[0][1]);
      banterNext = { npc: byId[pick.lines[1][0]], text: pick.lines[1][1], wait: 3.2 };
      return true;
    }
    function updateDialogue(dt) {
      // Remember when Margot last parked the car and when she was last in the Creepy House
      if (dlgWasDriving && !driving) lastCarExitAt = dogTime;
      dlgWasDriving = driving;
      if (inCreepy) lastCreepyAt = dogTime;

      if (banterNext) {
        banterNext.wait -= dt;
        if (banterNext.wait <= 0) {
          if (!banterBlocked() && banterNext.npc.following) banterSay(banterNext.npc, banterNext.text);
          banterNext = null;
        }
        return;
      }
      banterWalkers.length = 0;
      for (let i = 0; i < npcs.length; i++) {
        const n = npcs[i];
        if (n.following && Math.hypot(player.position.x - n.group.position.x, player.position.z - n.group.position.z) < 16) banterWalkers.push(n);
      }
      if (banterWalkers.length < 2) {
        if (banterTimer < 30) banterTimer = 30 + Math.random() * 15;
        return;
      }
      if (banterBlocked()) {
        // Never butt in: wait until Margot is free, then give her a moment
        if (banterTimer < 5) banterTimer = 5;
        return;
      }
      banterTimer -= dt;
      if (banterTimer <= 0) {
        banterTimer = 30 + Math.random() * 15;
        startBanter();
      }
    }

    // ==================================================================
    // PHASE 3: signature props, idle life (blinking, breathing, head turns,
    // waving) and daily routines
    // ==================================================================
    // ---- Signature props ----
    (function () {
      const part = (parent, geo, mat, x, y, z) => {
        const m = new THREE.Mesh(geo, mat);
        m.position.set(x, y, z);
        m.castShadow = true;
        parent.add(m);
        return m;
      };
      const hand = (npc) => npc.doll.rightArm.children[0];

      // Dotty: a paintbrush with a blob of red paint, held up ready to dab
      const brush = new THREE.Group();
      brush.position.set(0, -0.9, 0.05);
      brush.rotation.x = Math.PI / 2;
      part(brush, new THREE.CylinderGeometry(0.028, 0.034, 0.56, 8), M(0xc98a4b), 0, 0.12, 0);
      part(brush, new THREE.CylinderGeometry(0.04, 0.034, 0.1, 8), metalMat, 0, 0.43, 0);
      part(brush, new THREE.ConeGeometry(0.055, 0.2, 8), M(0xe23b4e, 0.5), 0, 0.57, 0);
      hand(dotty).add(brush);
      dotty.holdRight = -0.6;
      dotty.waveLeft = true;

      // Poppy: a little sunny yellow watering can, held out in front of her
      const can = new THREE.Group();
      can.position.set(0, -1.16, 0.06);
      can.rotation.x = 0.4;
      can.scale.setScalar(1.25);
      const canMat = M(0xffd84d, 0.5);
      part(can, new THREE.CylinderGeometry(0.17, 0.19, 0.28, 14), canMat, 0, 0, 0);
      part(can, new THREE.CylinderGeometry(0.028, 0.04, 0.34, 8), canMat, 0, 0.06, 0.28).rotation.x = 1.0;
      part(can, new THREE.CylinderGeometry(0.07, 0.03, 0.06, 10), canMat, 0, 0.15, 0.43).rotation.x = 1.0;
      const canHandle = part(can, new THREE.TorusGeometry(0.11, 0.022, 6, 14, Math.PI), canMat, 0, 0.14, 0);
      canHandle.rotation.y = Math.PI / 2;
      hand(poppy).add(can);
      poppy.holdRight = -0.4;
      poppy.waveLeft = true;

      // Coco: a takeaway coffee cup, held upright
      const cup = new THREE.Group();
      cup.position.set(0, -0.95, 0.1);
      cup.rotation.x = 0.6;
      part(cup, new THREE.CylinderGeometry(0.085, 0.065, 0.2, 14), trimWhite, 0, 0, 0);
      part(cup, new THREE.CylinderGeometry(0.083, 0.072, 0.09, 14), cafeTrim, 0, -0.01, 0);
      part(cup, new THREE.CylinderGeometry(0.09, 0.09, 0.03, 14), cafeTrim, 0, 0.11, 0);
      hand(coco).add(cup);
      coco.holdRight = -0.6;
      coco.waveLeft = true;

      // Freya: a football at her feet that goes wherever she goes
      const ball = new THREE.Group();
      ball.position.set(0.62, 0.27, 0.5);
      part(ball, new THREE.SphereGeometry(0.26, 14, 10), trimWhite, 0, 0, 0);
      [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].forEach(([x, y, z]) => {
        part(ball, sqBall, dogBlack, x * 0.19, y * 0.19, z * 0.19).scale.setScalar(0.2);
      });
      freya.group.add(ball);
      freya.ball = ball;
      freya.pace = 1.35;
    })();

    // ---- Where everyone spends their day ----
    const LANE_N = 10.9;           // a clear line along the gardens on Margot's side of the road
    const LANE_S = 26.5;           // and along the pavement on Stella's side
    const DAY_PLAN = {             // [from hour, to hour, place]; the rest of the day is spent in the garden
      olivia: [[12, 13.5, "squish"], [14, 16, "cafe"]],
      stella: [[15, 16.5, "cafe"]],
      dotty: [[13, 14.5, "cafe"], [15.5, 17, "squish"]],
      poppy: [[14, 16, "cafe"]],
      freya: [[12.5, 13.5, "squish"], [15, 16.5, "cafe"]],
      megan: [[13.5, 15, "cafe"], [16, 17, "squish"]],
      eve: [[13, 14, "squish"], [14.5, 16, "cafe"]]
    };
    (function () {
      const homes = {
        stella: { hx: -70, flip: true },
        freya: { hx: -70, flip: true },
        megan: { hx: 30, flip: true },
        eve: { hx: 120, flip: true }
      };
      HOUSES.forEach((h) => (homes[h[0].toLowerCase()] = { hx: h[1], flip: h[2] }));
      const cafeIn = [[CAFE_X, 9.4], [CAFE_X, 4.6]];
      const squishIn = [[SQ_X, 9.4], [SQ_X, 4.6]];
      const cafeSpot = {
        olivia: [CAFE_X - 7.2, 10.7], dotty: [CAFE_X - 5.0, 10.7], megan: [CAFE_X + 5.0, 10.7], freya: [CAFE_X + 7.4, 10.7],
        eve: [CAFE_X + 2.9, 9.8], stella: [CAFE_X + 3.2, 2.4, true], poppy: [CAFE_X - 3.2, 2.4, true]
      };
      const squishSpot = {
        olivia: [SQ_X - 6.9, -1.2, -Math.PI / 2], freya: [SQ_X + 6.9, 0.6, Math.PI / 2], dotty: [SQ_X - 3.4, 3.4, 2.3],
        megan: [SQ_X + 3.4, 3.2, -2.3], eve: [SQ_X - 6.9, 2.2, -Math.PI / 2], stella: [SQ_X + 3.4, 3.2, -2.3], poppy: [SQ_X - 3.4, 3.4, 2.3]
      };
      npcs.forEach((n) => {
        n.homeYaw = n.baseYaw;
        n.exit = [];
        if (n.counter) {
          // Shopkeepers potter about behind their counters
          n.routine = { counter: { lane: LANE_N, approach: [], yaw: 0, stroll: true, spots: [[n.home.x, n.home.z], [n.home.x - 2.2, n.home.z], [n.home.x + 2.0, n.home.z]] } };
          return;
        }
        const h = homes[n.id];
        const lane = h.flip ? LANE_S : LANE_N;
        const zG = (z) => (h.flip ? 38 - z : z);                 // a spot in the front garden
        const zH = (lz) => (h.flip ? 32 + lz : 6 - lz);          // a spot measured in from the front wall
        const c = cafeSpot[n.id], s = squishSpot[n.id];
        n.routine = {
          garden: { lane, approach: [], yaw: n.homeYaw, stroll: true, spots: [[n.home.x, n.home.z], [h.hx - 4.5, zG(8.2)], [h.hx + 5.2, zG(8.4)], [h.hx - 2.6, zG(10.2)], [h.hx + 5.6, zG(10.1)]] },
          inside: { lane, approach: [[h.hx, zH(-2.4)], [h.hx, zH(2.2)]], yaw: h.flip ? Math.PI : 0, spots: [[h.hx + 0.6, zH(5)]] },
          cafe: { lane: LANE_N, approach: c[2] ? cafeIn : [], yaw: Math.PI, spots: [[c[0], c[1]]] },
          squish: { lane: LANE_N, approach: squishIn, yaw: s[2], spots: [[s[0], s[1]]] }
        };
      });
      // Freya, Megan and Eve's houses are on Bramble Row, not the main road,
      // so their garden/inside phases need Bramble Row's own geometry - the
      // generic pass above just built them using the main road's by mistake.
      const BR_NORTH = ROAD2_Z[1], BR_GARDEN = ROAD2_Z[1] + 6;
      [freya, megan, eve].forEach((n) => {
        const h = homes[n.id];
        const lane = LANE2_S;
        const zG = (z) => BR_GARDEN - z;
        const zH = (lz) => BR_NORTH + lz;
        n.routine.garden = { lane, approach: [], yaw: n.homeYaw, stroll: true, spots: [[n.home.x, n.home.z], [h.hx - 4.5, zG(8.2)], [h.hx + 5.2, zG(8.4)], [h.hx - 2.6, zG(10.2)], [h.hx + 5.6, zG(10.1)]] };
        n.routine.inside = { lane, approach: [[h.hx, zH(-2.4)], [h.hx, zH(2.2)]], yaw: Math.PI, spots: [[h.hx + 0.6, zH(5)]] };
      });
    })();
    function routineWant(n) {
      if (n.jailed && n.routine.cell) return "cell";
      if (n.routine.station && jailBusy()) return "station";
      if (n.counter) return n.routine.inside && !cafeOpen() ? "inside" : "counter";
      if (n.routine.wander) {
        const w = n.routine.wander;
        return w.rest && !(dayHour >= w.from && dayHour < w.to) ? w.rest : "wander";
      }
      if (dayHour >= 20 || dayHour < 7) return "inside";
      if (n.routine.hide && storyStellaHiding()) return "hide";
      if (n.routine.school && schoolRunTime()) return "school";
      if (n.routine.visit && jailVisitTime()) return "visit";
      if (n === stella && cuddlesHere() && dayHour >= 13 && dayHour < 15) return "squish";
      const plan = DAY_PLAN[n.id];
      for (let i = 0; i < plan.length; i++) {
        if (dayHour >= plan[i][0] && dayHour < plan[i][1]) return plan[i][2];
      }
      return "garden";
    }
    // Put a neighbour straight where they should be (used when nobody is there to see)
    function routinePlace(n, key, spot) {
      const to = n.routine[key];
      n.group.position.set(spot[0], groundHeight(spot[0], spot[1]), spot[1]);
      n.place = key;
      n.dest = key;
      n.arrived = true;
      n.path = null;
      n.walking = false;
      n.baseYaw = to.yaw;
      n.group.rotation.y = to.yaw;
      n.pause = 2 + Math.random() * 5;
      n.exit = to.approach.slice().reverse();
      n.exitLane = to.lane;
    }
    // A walking route: out of wherever they are, along the lane, then in to the new spot
    function routineRoute(n, key, spot) {
      const to = n.routine[key];
      const g = n.group.position;
      n.dest = key;
      n.rstuck = 0;
      if (to.stroll && n.place === key && n.arrived) {
        // Just pottering about where they already are
        n.path = [[spot[0], spot[1], 0]];
        n.speed = 2.2 * (n.pace || 1);
        return;
      }
      n.arrived = false;
      const pts = n.exit.map((e) => [e[0], e[1], 2]);
      const sx = pts.length ? pts[pts.length - 1][0] : g.x;
      const laneA = pts.length ? n.exitLane : (g.z > 19 ? LANE_S : LANE_N);
      const fx = to.approach.length ? to.approach[0][0] : spot[0];
      pts.push([sx, laneA, 0]);
      if (laneA !== to.lane) pts.push([sx, to.lane, 0]);
      pts.push([fx, to.lane, 0]);
      to.approach.forEach((a) => pts.push([a[0], a[1], 1]));
      pts.push([spot[0], spot[1], 0]);
      n.path = pts;
      n.speed = (key === "school" ? 8.5 : 5.2) * (n.pace || 1);   // nobody wants to be late for school
    }
    function routineStep(n, dt, dist) {
      // On stage for the showcase: stay exactly where the show puts them
      if (n.onStage) {
        n.walking = false;
        return;
      }
      // Routines pause while a neighbour is following Margot or talking to her
      if (n.following || talkingTo === n) {
        n.walking = false;
        if (n.following) {
          n.goal = null;
          n.path = null;
          n.place = null;
          n.exit.length = 0;
        }
        return;
      }
      const want = routineWant(n);
      if (want !== n.goal) {
        const first = n.goal === undefined;
        n.goal = want;
        const spot = n.routine[want].spots[0];
        if (first) routinePlace(n, want, spot);
        else routineRoute(n, want, spot);
      }
      if (!n.path) {
        // Standing about: garden strollers and shopkeepers wander to another spot now and then
        const here = n.routine[n.place];
        if (!here || !here.stroll) return;
        const spots = here.spots;
        if (dist > 60) {
          // Town wanderers keep moving on even when nobody is watching: every so often they
          // turn up at the next stop on their loop (as long as Margot would not see them appear)
          if (here.ring && dist > 70) {
            n.pause -= dt;
            if (n.pause <= 0) {
              n.pause = 12 + Math.random() * 10;
              const idx = ((n.ringIdx || 0) + 1) % spots.length;
              if (Math.hypot(player.position.x - spots[idx][0], player.position.z - spots[idx][1]) > 70) {
                n.ringIdx = idx;
                n.group.position.set(spots[idx][0], groundHeight(spots[idx][0], spots[idx][1]), spots[idx][1]);
              }
            }
          }
          return;
        }
        n.pause -= dt;
        if (n.pause > 0) return;
        let pick;
        if (here.ring) {
          n.ringIdx = ((n.ringIdx || 0) + 1) % spots.length;
          pick = spots[n.ringIdx];
        } else {
          pick = spots[Math.floor(Math.random() * spots.length)];
          if (Math.hypot(pick[0] - n.group.position.x, pick[1] - n.group.position.z) < 1) pick = spots[(spots.indexOf(pick) + 1) % spots.length];
        }
        routineRoute(n, n.place, pick);
        return;
      }
      const g = n.group.position;
      if (dist > 70) {
        // Too far away to see: skip the walk, unless Margot is waiting where they are heading
        const end = n.path[n.path.length - 1];
        if (Math.hypot(player.position.x - end[0], player.position.z - end[1]) > 70) {
          routinePlace(n, n.dest, end);
          return;
        }
      }
      const wp = n.path[0];
      const dx = wp[0] - g.x, dz = wp[1] - g.z;
      const d = Math.hypot(dx, dz);
      const step = n.speed * dt;
      if (d <= Math.max(0.25, step)) {
        n.path.shift();
        if (wp[2] === 1) {
          n.exit.unshift([wp[0], wp[1]]);
          n.exitLane = n.routine[n.dest].lane;
        } else if (wp[2] === 2) n.exit.shift();
        if (!n.path.length) {
          n.path = null;
          n.place = n.dest;
          n.arrived = true;
          n.walking = false;
          n.baseYaw = n.routine[n.dest].yaw;
          n.pause = 3 + Math.random() * 6;
        }
        return;
      }
      const bx = g.x, bz = g.z;
      g.x += (dx / d) * step;
      g.z += (dz / d) * step;
      resolveCollisions(g, 0.45);
      g.y = groundHeight(g.x, g.z);
      const mx = g.x - bx, mz = g.z - bz;
      const moved = Math.hypot(mx, mz);
      n.rstuck = moved < step * 0.4 ? n.rstuck + dt : 0;
      if (n.rstuck > 1.2) {
        // Something is in the way (a parked car, say): hop to the next point on the route
        g.x = wp[0];
        g.z = wp[1];
        n.rstuck = 0;
      }
      if (moved > 0.0005) {
        let diff = Math.atan2(mx, mz) - n.group.rotation.y;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        n.group.rotation.y += diff * Math.min(1, dt * 10);
      }
      n.walking = true;
      const brisk = n.speed > 3;
      n.walk += dt * (brisk ? 11 : 6.5);
      const sw = Math.sin(n.walk) * (brisk ? 0.75 : 0.45);
      const doll = n.doll;
      doll.leftLeg.rotation.x = sw;
      doll.rightLeg.rotation.x = -sw;
      doll.leftArm.rotation.x = -sw * 0.85;
      doll.rightArm.rotation.x = n.holdRight ? n.holdRight + sw * 0.25 : sw * 0.85;
    }

    // ---- Idle life: blinking, breathing, glancing about and waving ----
    function newLife() {
      return { blink: 1 + Math.random() * 4, lid: 0, look: 2 + Math.random() * 4, yaw: 0, wave: 0, armed: true, waving: false, ph: Math.random() * 6.28 };
    }
    function blinkAndBreathe(doll, life, dt) {
      life.blink -= dt;
      if (life.blink <= 0) {
        life.lid = 0.13;
        life.blink = Math.random() < 0.15 ? 0.32 : 2.4 + Math.random() * 3.8;
      }
      if (life.lid > 0) life.lid -= dt;
      const shut = life.lid > 0;
      if (doll.lids[0].visible !== shut) {
        doll.lids[0].visible = shut;
        doll.lids[1].visible = shut;
      }
      const b = Math.sin(dogTime * 1.9 + life.ph);
      doll.torso.scale.x = (doll.girthX || 1) * (1 + b * 0.012);
      doll.torso.scale.z = 0.72 * (doll.girthZ || 1) * (1 + b * 0.03);
      doll.head.position.y = (doll.headY || 0) + b * 0.008;
    }
    function idleLife(n, dt, dist) {
      const doll = n.doll;
      const life = n.life || (n.life = newLife());
      blinkAndBreathe(doll, life, dt);
      const moving = n.isMoving || n.walking;

      // Occasional head turns; they keep their eyes on Margot when she is close
      life.look -= dt;
      if (life.look <= 0) {
        life.look = 2.5 + Math.random() * 5;
        const attentive = moving || n.following || talkingTo === n || dist < 7;
        life.yaw = attentive ? (Math.random() - 0.5) * 0.2 : Math.random() < 0.35 ? 0 : (Math.random() - 0.5) * 0.8;
      }
      doll.head.rotation.y += (life.yaw - doll.head.rotation.y) * Math.min(1, dt * 3);

      // A wave when Margot walks up
      if (dist > 13) life.armed = true;
      else if (dist < 9 && life.armed && !n.following && talkingTo !== n && !driving) {
        life.armed = false;
        life.wave = 1.7;
      }
      const waveArm = n.waveLeft ? doll.leftArm : doll.rightArm;
      if (life.wave > 0) life.wave -= dt;
      const wavingNow = life.wave > 0 && !moving;
      if (wavingNow) {
        waveArm.rotation.x += (-2.8 - waveArm.rotation.x) * Math.min(1, dt * 10);
        waveArm.rotation.z = Math.sin(dogTime * 12) * 0.32;
        life.waving = true;
      } else if (life.waving) {
        waveArm.rotation.z = 0;
        life.waving = false;
      }
      if (!moving) {
        // Arms settle: a held prop stays raised, everything else hangs by their side
        if (!(wavingNow && waveArm === doll.rightArm)) doll.rightArm.rotation.x += ((n.holdRight || 0) - doll.rightArm.rotation.x) * Math.min(1, dt * 6);
        if (!(wavingNow && waveArm === doll.leftArm)) doll.leftArm.rotation.x += (0 - doll.leftArm.rotation.x) * Math.min(1, dt * 6);
      }
      if (n.ball && moving) {
        n.ball.rotation.x += dt * 9;
        n.ball.position.z = 0.5 + Math.sin(n.walk) * 0.1;
      }
    }
    const margotLife = newLife();
    function updateNeighbourLife(dt) {
      for (let i = 0; i < npcs.length; i++) {
        const n = npcs[i];
        const dist = Math.hypot(player.position.x - n.group.position.x, player.position.z - n.group.position.z);
        routineStep(n, dt, dist);
        // Only neighbours near Margot are animated
        if (dist < 45) idleLife(n, dt, dist);
      }
      if (player.visible) blinkAndBreathe(margotDoll, margotLife, dt);
    }

    // ==================================================================
    // PHASE 5: St John's School and the Spanish lesson
    // ==================================================================
    const SCHOOL_X = 270;
    const school = makeBuilding(SCHOOL_X, true, {
      W: 13, D: 14, name: "St John's School", wall: M(0xfff3c4), trim: M(0xe23b4e, 0.6), floor: ["#f3e3c3", "#fff8e6"],
      awning: ["#e23b4e", "#ffffff"], sign: "St John's School", signW: 9, signSize: 56, signBg: "#ffd84d", signFg: "#b0203a"
    });
    // A framed picture and fairy lights near the entrance, school-red.
    addFramedPicture(school.X - 4, 3.3, school.zf(school.D - 0.08), 0xe23b4e);
    addFairyLights(school.X, 4.6, school.zf(0.3), school.W - 4, "x", 0xffd98a);
    const SCHOOL_DESK = { x: SCHOOL_X, z: school.zf(8.5) };          // Margot's desk
    const SCHOOL_BOARD = { x: SCHOOL_X, z: school.zf(12.6) };
    let margotSeat = null;
    const schoolSeats = {};
    (function () {
      const wood = M(0xe8c89a, 0.6);
      // Green chalkboard on the back wall
      school.box(7.5, 3.0, 0.12, 0, 3.1, 13.74, cafeTrim, { castShadow: false });
      makeSignBoard(["¡Hola!", "Spanish quiz today"], 7, 2.5, "#2f6b4a", "#ffffff", 46, SCHOOL_X, 3.1, school.zf(13.64), true);
      school.box(7.5, 0.1, 0.3, 0, 1.75, 13.55, cafeTrim, { castShadow: false });
      // Rows of desks, each with a chair. Margot's is the pink one in the front row.
      const desk = (lx, lz, who) => {
        const mine = who === "margot";
        school.box(1.7, 0.1, 0.9, lx, 1.25, lz, mine ? M(0xff8fc0, 0.5) : wood, { solid: true });
        [-0.7, 0.7].forEach((ox) => school.box(0.1, 1.0, 0.7, lx + ox, 0.7, lz, metalMat, { castShadow: false }));
        addChair(SCHOOL_X + lx, 0.2, school.zf(lz - 1.0), 0);
        const seat = seats.pop();                                   // school chairs are not for general sitting
        if (mine) {
          margotSeat = seat;
          makeSignBoard(["Margot"], 0.9, 0.3, "#ffffff", "#d6408f", 110, SCHOOL_X + lx, 1.46, school.zf(lz + 0.36), true);
        } else if (who) schoolSeats[who] = seat;
      };
      desk(-4, 8.5, "olivia");
      desk(0, 8.5, "margot");
      desk(4, 8.5, "freya");
      desk(-4, 5, "eve");
      desk(0, 5, null);
      desk(4, 5, null);
      // Teacher's desk with an apple on it
      school.box(2.4, 1.2, 1.0, -3.6, 0.8, 11.9, cafeTrim, { solid: true });
      const apple = new THREE.Mesh(sqBall, M(0xe23b4e, 0.4));
      apple.scale.setScalar(0.26);
      apple.position.set(SCHOOL_X - 3.0, 1.53, school.zf(11.9));
      scene.add(apple);
      // Playground bench outside
      const bx = SCHOOL_X - 4.3, bz = school.zf(-3.2);
      addBox(3, 0.15, 0.9, bx, 0.8, bz, cafeTrim, { solid: true });
      addBox(3, 0.8, 0.12, bx, 1.3, bz + 0.4, cafeTrim);
      addBox(0.2, 0.8, 0.8, bx - 1.3, 0.4, bz, lampMetalMat);
      addBox(0.2, 0.8, 0.8, bx + 1.3, 0.4, bz, lampMetalMat);
    })();
    const schoolDoor = addBox(3.2, 4.1, 0.25, SCHOOL_X, 2.25, school.zf(0), M(0xe23b4e, 0.5), { castShadow: false });
    const schoolDoorCollider = { minX: SCHOOL_X - 1.7, maxX: SCHOOL_X + 1.7, minY: 0, maxY: 4.4, minZ: school.zf(0) - 0.4, maxZ: school.zf(0) + 0.4, active: false };
    colliders.push(schoolDoorCollider);

    // Miss Garcia, the teacher, at the front of the class
    const garcia = (function () {
      const g = new THREE.Group();
      g.position.set(SCHOOL_X + 3.2, 0.2, school.zf(11.7));
      g.rotation.y = Math.PI;
      scene.add(g);
      const doll = buildDoll(g, {
        expr: "beam", eye: "#4a2e1c", skin: "#d9a98b", top: 0xfdfbf7, skirt: 0x2c3e70, lips: "#b0525e",
        hair: 0x2a1a12, hairDeep: 0x160d09, hairFront: 0x3a2418, hairFront2: 0x2a1a12, hairMinY: 1.9, locks: false
      });
      const tag = makeNameTag("Miss Garcia", "#ffe08a");
      tag.position.y = 4.05;
      g.add(tag);
      return { id: "garcia", name: "Miss Garcia", group: g, doll, size: 1 };
    })();
    VOICE_STYLE.garcia = { pitch: 1.04, rate: 0.95, like: /sonia|kate|serena|hazel/i };
    VOICE_ORDER.push("garcia");
    loadVoices();

    function isSchoolDay() {
      return weekdayIndex() <= 4;
    }
    function schoolOpen() {
      return isSchoolDay() && dayHour >= 8.5 && dayHour < 15.5;
    }
    // Olivia, Freya and Eve set off a little early so they are at their desks for 08:30
    function schoolRunTime() {
      return isSchoolDay() && dayHour >= 8 && dayHour < 15.5;
    }
    ["olivia", "freya", "eve"].forEach((id) => {
      const n = npcs.find((q) => q.id === id);
      const seat = schoolSeats[id];
      n.routine.school = { lane: LANE_S, approach: [[SCHOOL_X, school.zf(-2.4)], [SCHOOL_X, school.zf(2.2)]], yaw: 0, spots: [[seat.x, seat.z]] };
    });

    // ---- The Spanish quiz ----
    const SPANISH = [
      ["el perro", "dog"], ["el pollo", "chicken"], ["rosa", "pink"], ["naranja", "orange"], ["la galleta", "cookie"], ["la casa", "house"],
      ["el coche", "car"], ["hola", "hello"], ["gracias", "thank you"], ["el gato", "cat"], ["el sol", "sun"], ["la luna", "moon"],
      ["la música", "music"], ["la escuela", "school"], ["el amigo", "friend"], ["el chocolate", "chocolate"]
    ];
    const GARCIA = {
      greet: "Buenos días, Margot! Ready for today's Spanish quiz?",
      weekend: "St John's is closed for the weekend! Come back on Monday at 08:30.",
      correct: "¡Excelente! Spot on, Margot. That's 10 Girlblox.",
      wrong: "Nearly! That one means {answer}. You'll get it next time.",
      perfect: "¡Fantástico! Five out of five! Here's your 20 Girlblox Gold Star bonus.",
      done: "Brilliant work today, Margot! Come back tomorrow for a fresh set of Spanish words."
    };
    const quizPanel = document.getElementById("quizPanel");
    const quizTitleEl = document.getElementById("quizTitle");
    const quizWordEl = document.getElementById("quizWord");
    const quizItemsEl = document.getElementById("quizItems");
    const quizSayEl = document.getElementById("quizSay");
    const quizHintEl = document.getElementById("quizHint");
    let quiz = null;
    let schoolGreetDay = 0;
    let toldNoSpanish = false;
    function shuffled(list) {
      const a = list.slice();
      for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const t2 = a[i];
        a[i] = a[j];
        a[j] = t2;
      }
      return a;
    }
    // Miss Garcia says the Spanish word aloud in a Spanish (Spain) voice, if the browser has one
    function spanishVoice() {
      if (!window.speechSynthesis) return null;
      const all = speechSynthesis.getVoices() || [];
      const pick = (list) => list.find((v) => /m[oó]nica|elvira|helena|laura|luc[ií]a|conchita|female|google español/i.test(v.name)) || list[0] || null;
      return pick(all.filter((v) => /^es[-_]ES/i.test(v.lang))) || pick(all.filter((v) => /^es/i.test(v.lang)));
    }
    function speakSpanish(word) {
      if (!voicesOn || !window.speechSynthesis || !window.SpeechSynthesisUtterance) return;
      const v = spanishVoice();
      const known = (speechSynthesis.getVoices() || []).length > 0;
      if (!v && known) {
        // No Spanish voice installed: show the word rather than have an English voice mangle it
        if (!toldNoSpanish) {
          toldNoSpanish = true;
          toast("This browser has no Spanish voice, so the words are shown instead", 3500);
        }
        return;
      }
      const u = new SpeechSynthesisUtterance(word);
      if (v) u.voice = v;
      u.lang = v ? v.lang : "es-ES";
      u.rate = 0.85;
      u.pitch = 1.05;
      holdMic(1500);
      if (speechSynthesis.pending) speechSynthesis.cancel();
      speechSynthesis.speak(u);
    }
    function garciaSay(text) {
      npcSay(garcia, text, 5.5);
      if (quiz) quizSayEl.textContent = "Miss Garcia: " + text;
    }
    function renderQuiz() {
      if (!quiz) return;
      const q = quiz.qs[Math.min(quiz.i, quiz.qs.length - 1)];
      const over = quiz.phase === "done";
      quizTitleEl.textContent = over ? "Lesson finished: " + quiz.score + " out of 5" : "Spanish with Miss Garcia · Question " + (quiz.i + 1) + " of 5";
      quizWordEl.textContent = quiz.phase === "intro" ? "¡Hola!" : "🔊 " + q.es;
      quizItemsEl.textContent = "";
      if (quiz.phase !== "intro") {
        q.opts.forEach((opt, k) => {
          const row = document.createElement("div");
          let cls = "shopRow";
          if (quiz.phase === "ask" && usingPad && k === quiz.sel) cls += " selected";
          if (quiz.phase !== "ask" && k === q.ans) cls += " right";
          if (quiz.phase !== "ask" && k === q.pick && k !== q.ans) cls += " wrong";
          row.className = cls;
          const nm = document.createElement("span");
          nm.textContent = (k + 1) + ". " + opt;
          row.appendChild(nm);
          row.addEventListener("click", () => quizAnswer(k));
          quizItemsEl.appendChild(row);
        });
      }
      quizHintEl.textContent = over ? "Well done! See you tomorrow."
        : usingPad ? "D-Pad to choose · X to answer · B to leave" : "Press 1-4 or click the answer · click the word to hear it again · Esc to leave";
    }
    function quizAsk() {
      quiz.phase = "ask";
      quiz.sel = 0;
      quizSayEl.textContent = "Miss Garcia: What does this word mean?";
      renderQuiz();
      speakSpanish(quiz.qs[quiz.i].es);
    }
    function schoolClosedLine() {
      return isSchoolDay() ? "School has finished for today, Margot. See you at 08:30!" : GARCIA.weekend;
    }
    function startQuiz() {
      if (quiz) return;
      if (!schoolOpen()) {
        garciaSay(schoolClosedLine());
        return;
      }
      if (social.schoolDay === dayCount) {
        garciaSay(GARCIA.done);
        return;
      }
      const qs = shuffled(SPANISH).slice(0, 5).map(([es, en]) => {
        const others = shuffled(SPANISH.filter((w) => w[1] !== en)).slice(0, 3).map((w) => w[1]);
        const opts = shuffled(others.concat([en]));
        return { es, en, opts, ans: opts.indexOf(en), pick: -1 };
      });
      quiz = { qs, i: 0, score: 0, earned: 0, sel: 0, wait: 0, phase: "intro", answered: 0 };
      lessonActive = true;
      if (talkingTo) endConvo();
      closeShop();
      toggleBag(false);
      if (wardrobeOpen) toggleWardrobe(false);
      if (decorOpen) toggleDecor(false);
      sitting = margotSeat;                                          // Margot takes her seat
      quizPanel.style.display = "block";
      if (schoolGreetDay !== dayCount) {
        schoolGreetDay = dayCount;
        quiz.wait = 2.8;
        renderQuiz();
        garciaSay(GARCIA.greet);
      } else quizAsk();
    }
    function closeQuiz() {
      if (!quiz) return;
      const early = quiz.phase !== "done" && quiz.answered > 0;
      quiz = null;
      lessonActive = false;
      quizPanel.style.display = "none";
      if (sitting === margotSeat) standUp();
      if (early) toast("Lesson ended early. Come back tomorrow for a new one", 3000);
    }
    function quizMove(step) {
      if (!quiz || quiz.phase !== "ask") return;
      quiz.sel = (quiz.sel + step + 4) % 4;
      renderQuiz();
    }
    function quizAnswer(k) {
      if (!quiz || quiz.phase !== "ask" || k < 0 || k > 3) return;
      const q = quiz.qs[quiz.i];
      q.pick = k;
      quiz.answered++;
      social.schoolDay = dayCount;                                   // one paid lesson per school day
      quiz.phase = "feedback";
      if (k === q.ans) {
        quiz.score++;
        quiz.earned += 10;
        coins += 10;
        renderHotbar();
        quiz.wait = 2.4;
        garciaSay(GARCIA.correct);
      } else {
        quiz.wait = 3.6;
        garciaSay(GARCIA.wrong.replace("{answer}", q.en));
      }
      renderQuiz();
    }
    function quizFinish() {
      quiz.phase = "done";
      quiz.wait = 4.5;
      if (quiz.score === 5) {
        coins += 20;
        quiz.earned += 20;
        social.goldStars = (social.goldStars || 0) + 1;
        garciaSay(GARCIA.perfect);
        toast("Gold Star! 5 out of 5. You earned " + quiz.earned + " Girlblox", 4000);
        spawnHeart(player.position.x, player.position.y + 4, player.position.z);
      } else {
        garciaSay("Well done, Margot! " + quiz.score + " out of 5 today. See you tomorrow!");
        toast("Lesson finished: " + quiz.score + " out of 5. You earned " + quiz.earned + " Girlblox", 4000);
      }
      renderHotbar();
      renderQuiz();
      saveGame(true);
    }
    quizWordEl.addEventListener("click", () => {
      if (quiz && quiz.phase !== "intro") speakSpanish(quiz.qs[Math.min(quiz.i, 4)].es);
    });

    function considerSchool(consider, d2, P) {
      if (Math.abs(P.x - SCHOOL_X) > 12 || P.z < 22) return;
      if (P.z > school.zf(0)) {
        consider({ type: "lesson" }, d2(SCHOOL_DESK.x, SCHOOL_DESK.z), 3.2);
        consider({ type: "lesson" }, d2(SCHOOL_BOARD.x, SCHOOL_BOARD.z), 3.4);
        consider({ type: "lesson" }, d2(garcia.group.position.x, garcia.group.position.z), 3.4);
      } else if (!schoolOpen()) consider({ type: "schooldoor" }, d2(SCHOOL_X, school.zf(-1.2)), 4.2);
    }
    function schoolPrompt(type, key) {
      if (type === "schooldoor") {
        return isSchoolDay() ? "St John's School is open Monday to Friday, 08:30 to 15:30" : GARCIA.weekend;
      }
      if (!schoolOpen()) return "School has finished for today";
      if (social.schoolDay === dayCount) return "Today's Spanish lesson is done. Come back tomorrow";
      return "Press " + key + " to start today's Spanish lesson";
    }
    function updateSchool(dt) {
      const P = player.position;
      const shut = !schoolOpen();
      schoolDoor.visible = shut;
      schoolDoorCollider.active = shut && P.z < school.zf(0);
      // Pupils at their desks
      for (const id in schoolSeats) {
        const n = npcs.find((q) => q.id === id);
        const seated = n.goal === "school" && n.place === "school" && !n.path && !n.following;
        if (seated) {
          n.group.position.y = 0.46;
          n.group.rotation.y = 0;
          n.doll.leftLeg.rotation.x = -1.4;
          n.doll.rightLeg.rotation.x = -1.4;
        } else if (n.seated) n.group.position.y = groundHeight(n.group.position.x, n.group.position.z);
        n.seated = seated;
      }
      const dist = Math.hypot(P.x - garcia.group.position.x, P.z - garcia.group.position.z);
      if (dist < 45) idleLife(garcia, dt, dist);
      // A hello as Margot walks into class
      const inClass = Math.abs(P.x - SCHOOL_X) < 6.5 && P.z > school.zf(0.5) && P.z < school.zf(14);
      if (inClass && !quiz && !shut && schoolGreetDay !== dayCount && social.schoolDay !== dayCount) {
        schoolGreetDay = dayCount;
        garciaSay(GARCIA.greet);
      }
      if (!quiz) return;
      if (sitting !== margotSeat) {
        closeQuiz();                                                 // she stood up
        return;
      }
      if (quiz.phase === "ask") return;
      quiz.wait -= dt;
      if (quiz.wait > 0) return;
      if (quiz.phase === "intro") quizAsk();
      else if (quiz.phase === "feedback") {
        quiz.i++;
        if (quiz.i < quiz.qs.length) quizAsk();
        else {
          quiz.i = quiz.qs.length - 1;
          quizFinish();
        }
      } else closeQuiz();
    }

    // ==================================================================
    // PHASE 4: The Big Street Showcase (an optional four chapter storyline)
    // ==================================================================
    const story = { ch: 0, step: "", helpers: {}, flags: {}, outfit: "" };
    const STORY_TITLES = ["", "Chapter 1: The Rival Show", "Chapter 2: Everyone's Invited", "Chapter 3: Rehearsals and a Wobble",
      "Chapter 4: The Big Night", "The Big Street Showcase: complete!"];
    const STORY = {
      brag: "I'm hosting an exclusive Royal Harp Evening in my garden. Nobody on this street is posh enough for an invite.",
      forget: "Forget her, Margot! Put on a proper concert at the Concert Hall where everyone's invited!",
      harp: "My Royal Harp Evening will be the talk of the street. Your little concert doesn't stand a chance.",
      hurt: "Helpers? How sweet. A princess needs no help. None at all. Not even a tiny bit.",
      cheer: "Multi skills, Margot! Singing, dancing, and being the best mate on the street. You've got this.",
      admit: "Fine. Perhaps your concert sounds... marginally fun. If somebody invited me. Which nobody has.",
      endStella: "I suppose... everyone's invited was a rather good idea. Don't tell anyone I said that.",
      endOlivia: "Best night ever! And nobody had to do their spellings!"
    };
    const HELPERS = {
      coco: { job: "Coco", hint: "Word is there's a showcase coming, lovely!", chip: "Will you do the refreshments?", re: /refreshment|hot choc|drinks|showcase|concert|help/,
        yes: "♪ Hot chocolate for the whole crowd, sing it loud! ♪ Count me in, lovely. Refreshments are sorted." },
      dotty: { job: "Dotty", hint: "Is it true there's going to be a showcase? I've got SO many ideas.", chip: "Will you make the posters?", re: /poster|decorat|showcase|concert|help/,
        yes: "Posters! Decorations! With DOTS! Yes, yes, yes. I'll start painting right now." },
      megan: { job: "Megan", hint: "Darling, a little bird says you've booked the Concert Hall.", chip: "Will you style the outfits?", re: /outfit|styl|showcase|concert|help/,
        yes: "Outfits for a whole showcase? Darling, I was born for this. Consider the wardrobe handled." },
      freya: { job: "Freya", hint: "I heard about the showcase! Does it need any running?", chip: "Will you lead the warm up?", re: /warm|danc|routine|showcase|concert|help/,
        yes: "A warm up AND a dance routine? I'm in! We start with star jumps." }
    };
    const STORY_OFFERS = {
      dyer: "I hear there is to be a showcase. I shall donate a squishie prize for the best dancer. Slow rising, naturally.",
      poppy: "A showcase! I'll bake fairy cakes for everyone. With extra sprinkles.",
      eve: "I'll invite the birds to your showcase. Captain Flap never misses a concert."
    };
    const STORY_CONTEXT = {
      2: {
        olivia: "How's the team coming along? We need Coco, Dotty, Megan and Freya!",
        coco: "Refreshments are all planned, lovely. Hot chocolate for everyone!", dotty: "I've done six posters already. They are VERY dotty.",
        megan: "I'm sketching showcase outfits as we speak, darling.", freya: "I've planned the warm up. Twenty star jumps, then the routine!"
      },
      3: {
        olivia: "Rehearsals going well? You're going to be amazing.", freya: "Have you rehearsed at the Dance Studio yet? I'll be watching your feet!",
        coco: "Don't worry about the big night, lovely. I'm practising my pouring.", megan: "Remember: showcase outfit on, sparkle on. Stylist's orders.",
        poppy: "The fairy cakes for the showcase are in the oven!", dyer: "The prize squishie is resting on the top shelf until the big night.",
        eve: "The birds have been practising their singing for you."
      },
      4: {
        olivia: "Tonight's the night! Concert Hall, this evening. Bring Winnie!", stella: "I'll be there this evening. Purely to supervise, you understand.",
        coco: "See you at the Concert Hall this evening, lovely. The hot chocolate is ready!", dotty: "My mural is finished and it's a SECRET until tonight!",
        freya: "Warmed up and ready for tonight. See you at the Concert Hall!", megan: "Outfit ready? See you at the Concert Hall this evening, superstar.",
        poppy: "I'll bring the fairy cakes to the Concert Hall this evening!", dyer: "I shall bring the prize to the Concert Hall this evening.",
        eve: "The birds and I will be at the Concert Hall this evening."
      },
      5: {
        olivia: "I still can't believe the showcase! Best night ever.", stella: "People keep asking about my harp solo. Naturally.",
        coco: "I've never sold so many hot chocolates as on showcase night, lovely!", dyer: "How is the golden trophy? Remember, gentle squeezes.",
        dotty: "My polka dot mural is still up in the Concert Hall. Have you seen it?", poppy: "Everyone loved the fairy cakes at the showcase. I've had three orders since!",
        freya: "That dance break! My legs ached for two days. Worth it.", megan: "Your showcase outfit is officially iconic, darling.",
        eve: "Captain Flap sat on the roof for the whole showcase. He told me."
      }
    };
    const KIND_RE = /brilliant|amazing|good|great|lovely|nice|cool|love|like|sounded|talent|sorry|please|friend/;
    const questTagEl = document.getElementById("questTag");
    const storyQueue = [];
    let questText = "";
    let questTick = 0;
    let show = null;               // the showcase while it is being performed

    // A hedge in Stella's garden for her to practise behind
    addBox(4.2, 1.5, 0.9, -8.5, 0.75, 28.0, bushMat, { solid: true });
    stella.routine.hide = { lane: LANE_S, approach: [[-5.5, 27.2], [-5.5, 29.7]], yaw: Math.PI, spots: [[-8.5, 29.8]] };
    function storyStellaHiding() {
      return story.ch === 3 && !!story.flags.cheer && !story.flags.admit;
    }

    // Dotty's polka dot mural and Stella's harp wait backstage until the big night
    const showMural = (function () {
      const c = document.createElement("canvas");
      c.width = 1024;
      c.height = 308;
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#fff6e0";
      ctx.fillRect(0, 0, 1024, 308);
      const dots = ["#ff5fa2", "#ffd84d", "#8fd3ff", "#7fe0a0", "#c9a8f0", "#ff9a3c", "#e23b4e"];
      for (let i = 0; i < 90; i++) {
        ctx.fillStyle = dots[i % dots.length];
        ctx.beginPath();
        ctx.arc((i * 137) % 1024, 12 + ((i * 71) % 150), 7 + (i % 4) * 3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = "#35383d";
      ctx.fillRect(0, 268, 1024, 40);
      [["#f4a8c4", "#d96b94"], ["#ffb066", "#e2742b"], ["#c7b0ee", "#7a4fc4"], ["#b9e6b0", "#2e9e6b"], ["#a9d4ff", "#2c3e70"], ["#ffe08a", "#ff4f9a"], ["#bfeedd", "#2aa6a6"]].forEach(([wall, roof], i) => {
        const x = 40 + i * 140;
        ctx.fillStyle = wall;
        ctx.fillRect(x, 196, 104, 72);
        ctx.fillStyle = roof;
        ctx.beginPath();
        ctx.moveTo(x - 10, 198);
        ctx.lineTo(x + 52, 150);
        ctx.lineTo(x + 114, 198);
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(x + 40, 228, 24, 40);
        for (let d = 0; d < 5; d++) {
          ctx.beginPath();
          ctx.arc(x + 14 + d * 19, 212 + (d % 2) * 26, 5, 0, Math.PI * 2);
          ctx.fill();
        }
      });
      ctx.fillStyle = "#d6408f";
      ctx.font = "bold 54px Segoe UI, Arial, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("OUR STREET", 512, 66);
      const m = new THREE.Mesh(new THREE.BoxGeometry(13, 3.9, 0.08), new THREE.MeshStandardMaterial({ map: new THREE.CanvasTexture(c), roughness: 0.7 }));
      m.position.set(HALL_X, 3.6, hall.zf(21.3));
      m.visible = false;
      scene.add(m);
      return m;
    })();
    const showHarp = (function () {
      const g = new THREE.Group();
      const gold = M(0xf7d060, 0.3);
      const bit = (w, h, x, y, rz) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.12), gold);
        m.position.set(x, y, 0);
        m.rotation.z = rz || 0;
        m.castShadow = true;
        g.add(m);
      };
      bit(0.12, 2.3, 0.55, 1.15);
      bit(1.2, 0.12, 0.02, 2.2, 0.28);
      bit(0.14, 2.3, -0.42, 1.1, -0.42);
      for (let i = 0; i < 6; i++) {
        const s = new THREE.Mesh(new THREE.BoxGeometry(0.02, 1.9 - i * 0.24, 0.02), trimWhite);
        s.position.set(0.42 - i * 0.15, 1.2 + i * 0.1, 0);
        g.add(s);
      }
      g.position.set(HALL_X + 6.4, 0.9, hall.zf(17.2));
      g.visible = false;
      scene.add(g);
      return g;
    })();

    function storyLater(seconds, fn) {
      storyQueue.push({ wait: seconds, fn });
    }
    function storySay(npc, text, seconds) {
      npcSay(npc, text, seconds || 6);
      logChat(npc.name, text);
    }
    function storyChime() {
      tone("triangle", 660, 990, 0.25, 0.14);
      tone("triangle", 990, 1320, 0.3, 0.14, 0.22);
    }
    function refreshStoryChips() {
      if (!talkingTo) return;
      chipList = chipsFor(talkingTo);
      if (chipSel >= chipList.length) chipSel = 0;
      renderChips();
    }
    function ch3Jobs() {
      const f = story.flags;
      return [!!f.dance, !!f.hall, !!f.cheer, !!f.outfit, !!f.posters, !!f.invited];
    }
    function questObjective() {
      const f = story.flags;
      if (story.ch === 1) {
        return story.step === "book" ? "Visit the Concert Hall to book the showcase"
          : story.step === "offer" ? "Talk to Olivia and say yes to the concert" : "Talk to Olivia about Stella's Royal Harp Evening";
      }
      if (story.ch === 2) {
        return "Recruit your helpers: " + Object.keys(HELPERS).map((id) => HELPERS[id].job + (story.helpers[id] ? " ✓" : "")).join(", ");
      }
      if (story.ch === 3) {
        const done = ch3Jobs().filter(Boolean).length;
        let job;
        if (!f.dance) job = "Rehearse your dancing at the Dance Studio";
        else if (!f.hall) job = "Rehearse your song at the Concert Hall";
        else if (!f.cheer) job = "The hall equipment wobbled! Talk to Olivia";
        else if (!story.outfit) job = "Ask Megan about your showcase outfit";
        else if (!f.outfit) job = story.outfit === "dress" ? "Wear a dress from Primarny and a Pandota accessory" : "Wear a top and bottoms from Primarny and a Pandota accessory";
        else if (!f.posters) job = "Collect the finished posters from Dotty";
        else if (!f.caught) job = "Somebody is rapping behind Stella's hedge. Go and look";
        else if (!f.admit) job = "Talk kindly to Stella";
        else job = "Invite Stella to the showcase";
        return job + " (" + done + " of 6 done)";
      }
      if (story.ch === 4) {
        return dayHour >= 17 ? "Step up to the microphone at the Concert Hall with Winnie" : "Go to the Concert Hall this evening (after 17:00) with Winnie";
      }
      if (story.ch === 5) return "Free play: the whole street remembers the big night";
      return "";
    }
    function renderQuest() {
      const text = story.ch ? STORY_TITLES[story.ch] + "|" + questObjective() : "";
      if (text === questText) return;
      questText = text;
      questTagEl.style.display = text ? "block" : "none";
      questTagEl.textContent = "";
      if (!text) return;
      const b = document.createElement("b");
      b.textContent = STORY_TITLES[story.ch];
      questTagEl.appendChild(b);
      questTagEl.appendChild(document.createTextNode(questObjective()));
    }
    function storyBoost(ids) {
      ids.forEach((id) => (social.friends[id] = (social.friends[id] || 0) + 1));
      renderTier();
    }
    function completeChapter(n, ids, message) {
      if (story.ch !== n) return;
      storyBoost(ids);
      story.ch = n + 1;
      story.step = "";
      toast(message, 4500);
      storyChime();
      renderQuest();
      refreshStoryChips();
      saveGame(true);
    }
    function beginStory(step) {
      story.ch = 1;
      story.step = step;
      toast("New story: The Big Street Showcase", 3500);
      storyChime();
      renderQuest();
    }
    // Something in Chapter 3 has been ticked off
    function storyChanged(message) {
      if (message) toast(message, 3500);
      renderQuest();
      refreshStoryChips();
      if (story.ch === 3 && ch3Jobs().every(Boolean)) {
        storyLater(4, () => completeChapter(3, ["olivia", "megan", "dotty", "stella", "freya"], "Chapter 3 complete! The big night is nearly here"));
      }
    }

    // A storyline scene instead of the usual greeting, when there is one
    function storyOpening(npc) {
      const f = story.flags;
      if (story.ch === 0) {
        if (npc === stella) {
          beginStory("olivia");
          return STORY.brag;
        }
        if (npc === olivia) {
          beginStory("offer");
          storyLater(3.2, () => storySay(stella, STORY.brag, 6));
          storyLater(9.5, () => storySay(olivia, STORY.forget, 7));
          return "Margot! Have you heard what Stella is telling everyone?";
        }
        return null;
      }
      if (story.ch === 1 && npc === olivia) {
        if (story.step === "olivia") {
          story.step = "offer";
          renderQuest();
          return STORY.forget;
        }
        if (story.step === "offer") return "So, shall we put on our own concert at the Concert Hall? Everyone's invited!";
        return null;
      }
      if (story.ch === 2) {
        const h = HELPERS[npc.id];
        return h && !story.helpers[npc.id] ? tierGreeting(npc) + " " + h.hint : null;
      }
      if (story.ch === 3) {
        if (npc === olivia && f.wobble && !f.cheer) {
          f.cheer = true;
          storyChanged();
          return STORY.cheer;
        }
        if (npc === megan && !story.outfit) return "There's my star! Showcase outfit time. Are we thinking sparkly dress or cool streetwear?";
        if (npc === dotty && !f.posters) {
          f.posters = true;
          storyChanged("Posters collected! Forty polka dots on every one");
          return "The posters are finished! Forty polka dots on every single one. Here you go, Margot!";
        }
        if (npc === stella && f.caught && !f.admit) {
          if (friendTier(stella) >= 1) {
            f.admit = true;
            storyChanged();
            return STORY.admit;
          }
          return "You heard NOTHING. I was... clearing my throat. Rhythmically.";
        }
        if (npc === stella && f.admit && !f.invited) return "Well? I'm still not invited. Not that I'm counting.";
      }
      return null;
    }
    // Quick replies that move the story on
    function storyChips(npc) {
      const f = story.flags;
      if (story.ch === 1 && npc === olivia && story.step === "offer") return ["Let's do it!", "Maybe later"];
      if (story.ch === 2 && HELPERS[npc.id] && !story.helpers[npc.id]) return [HELPERS[npc.id].chip];
      if (story.ch === 3) {
        if (npc === megan && !story.outfit) return ["Sparkly dress", "Cool streetwear"];
        if (npc === stella && f.caught && !f.admit) return ["That sounded brilliant!"];
        if (npc === stella && f.admit && !f.invited) return ["You're invited, Stella!"];
      }
      return [];
    }
    // What Margot says can move the story on too
    function storyChat(npc, text, pending) {
      const f = story.flags;
      if (story.ch === 1 && npc === olivia && story.step === "offer") {
        if (/let'?s do it|concert|showcase|book/.test(text) || (!pending && YES_RE.test(text))) {
          story.step = "book";
          renderQuest();
          return "Yes! Go to the Concert Hall and book it. I'll tell the whole street!";
        }
        if (/maybe later/.test(text) || (!pending && NO_RE.test(text))) return "No worries. The offer stands whenever you're ready!";
      }
      if (story.ch === 2) {
        const h = HELPERS[npc.id];
        if (h && !story.helpers[npc.id] && h.re.test(text)) {
          story.helpers[npc.id] = true;
          spawnHeart(npc.group.position.x, npc.group.position.y + 4.2, npc.group.position.z);
          const left = Object.keys(HELPERS).filter((id) => !story.helpers[id]).length;
          toast(left ? npc.name + " has joined the team! " + left + " to go" : npc.name + " has joined the team!", 3000);
          renderQuest();
          if (!left) storyLater(4, () => completeChapter(2, Object.keys(HELPERS), "Chapter 2 complete! Your team is ready"));
          return h.yes + (npc.counter ? "" : " Say 'follow me' if you want me along!");
        }
      }
      if (story.ch === 3) {
        if (npc === megan && !story.outfit) {
          const pick = /sparkl|dress/.test(text) ? "dress" : /street/.test(text) ? "street" : "";
          if (pick) {
            story.outfit = pick;
            storyChanged();
            return "Genius! We'll add a tiara or a bracelet and the fans will lose their minds. Get " +
              (pick === "dress" ? "a dress" : "a top and bottoms") + " at Primarny and something sparkly at Pandota, then put them on!";
          }
        }
        if (npc === stella && f.caught && !f.admit && KIND_RE.test(text)) {
          f.admit = true;
          storyChanged();
          return STORY.admit;
        }
        if (npc === stella && f.admit && !f.invited && /invite|come|join|everyone/.test(text)) {
          f.invited = true;
          spawnHeart(stella.group.position.x, stella.group.position.y + 4.4, stella.group.position.z);
          storyChanged("Stella is coming to the showcase!");
          return "I... suppose I could supervise. Somebody has to keep the standards up. I'll bring my harp.";
        }
      }
      return null;
    }
    // Remarks about the current chapter (first in the queue of context lines)
    function storyLineFor(npc) {
      const f = story.flags, id = npc.id;
      if (!story.ch) return null;
      if (story.ch === 2) {
        if (id === "stella" && !f.stellaHurt && Object.keys(story.helpers).length) {
          f.stellaHurt = true;
          return STORY.hurt;
        }
        if (STORY_OFFERS[id] && !f["offer_" + id]) {
          f["offer_" + id] = true;
          return STORY_OFFERS[id];
        }
      }
      if (dogTime < (npc.storyNext || 0)) return null;
      let line = null;
      if (id === "stella" && story.ch <= 3 && !f.cheer) line = STORY.harp;
      else if (story.ch === 1) line = id === "olivia" && story.step === "book" ? "Have you booked the Concert Hall yet? Everyone's invited, remember!" : null;
      else if (story.ch === 2 && HELPERS[id] && !story.helpers[id]) line = null;
      else line = (STORY_CONTEXT[story.ch] || {})[id] || null;
      if (!line) return null;
      if (story.ch === 5) {
        // After the big night they only bring it up now and then
        npc.storyNext = dogTime + 300;
        if (Math.random() < 0.5) return null;
      } else npc.storyNext = dogTime + 150;
      return line;
    }
    // The existing mini-games report in here
    function storyEvent(kind) {
      const f = story.flags;
      if (story.ch !== 3) return;
      if (kind === "dance" && !f.dance) {
        f.dance = true;
        storyChanged("Dance rehearsal done!");
      }
      if (kind === "gig" && !f.hall) {
        f.hall = true;
        f.wobble = true;
        storyLater(2.5, () => {
          // The wobble: crackling speakers and flickering lights
          tone("sawtooth", 95, 60, 0.45, 0.2);
          tone("square", 140, 50, 0.3, 0.12, 0.35);
          tone("sawtooth", 80, 55, 0.5, 0.2, 0.8);
          screenFlash();
          setTimeout(screenFlash, 500);
          margotSay("Oh no. The speakers are crackling and the lights keep flickering. What if the show flops?", 6);
          storyChanged();
        });
        storyLater(9, () => {
          if (!f.cheer && olivia.following) {
            f.cheer = true;
            storySay(olivia, STORY.cheer, 7);
            storyChanged();
          }
        });
      }
    }
    function storyNeedsHallRehearsal() {
      return story.ch === 3 && !story.flags.hall;
    }
    function storyShowcaseReady() {
      return story.ch === 4 && !show && dayHour >= 17 && dogDistance() < 25;
    }
    function storyGigPrompt(key) {
      if (storyShowcaseReady()) return "Press " + key + " to start The Big Street Showcase!";
      if (story.ch === 4 && !show) return dayHour >= 17 ? "Fetch Winnie first: the showcase needs its mascot" : "The showcase is this evening. Come back after 17:00 with Winnie";
      if (storyNeedsHallRehearsal()) return "Press " + key + " to Rehearse for the showcase";
      return null;
    }

    // ---- The big night ----
    const SHOW_CAST = [
      ["freya", -6, 17.0, true], ["stella", 5, 17.2, true], ["coco", -11, 16.4, true], ["dotty", 11, 19.4, true],
      ["olivia", -5, 13.6, false], ["megan", -2, 13.6, false], ["poppy", 1.5, 13.6, false], ["eve", 4.5, 13.6, false], ["dyer", 7.5, 13.6, false]
    ];
    function startShowcase() {
      if (talkingTo) endConvo();
      startGig();
      gig.showcase = true;
      show = { stage: 0, ended: false, cast: [] };
      SHOW_CAST.forEach(([id, lx, lz, onStage]) => {
        const n = npcs.find((q) => q.id === id);
        n.following = false;
        n.onStage = true;
        n.walking = false;
        n.path = null;
        const x = HALL_X + lx, z = hall.zf(lz);
        n.group.position.set(x, onStage ? 0.9 : 0.2, z);        // the stage top is 0.9 high
        n.group.rotation.y = onStage ? Math.PI : 0;
        show.cast.push({ n, y: n.group.position.y, onStage });
      });
      toast("The Big Street Showcase! Sing your heart out, Margot", 4000);
      storyChime();
    }
    const SHOW_BEATS = [
      [3, () => storySay(olivia, "Go on, Margot! Sing!", 4)],
      [8, () => storySay(freya, "Dance break! Follow my lead, everyone!", 5)],
      [14, () => storySay(coco, "♪ Hot chocolate, piping hot, plenty in the pot! ♪", 5)],
      [19, () => {
        showMural.visible = true;
        storySay(dotty, "Ta-da! Our whole street, in polka dots!", 5);
      }],
      [24, () => {
        showHarp.visible = true;
        storySay(stella, "I'm only here to supervise. ...Oh, go on then. Harp AND rap. Hit it, Margot!", 6);
      }]
    ];
    function finishShowcase() {
      npcs.forEach((n) => (social.friends[n.id] = (social.friends[n.id] || 0) + 1));
      addSquishie("trophy");
      storySay(dyer, "For the star of the showcase: one golden squishie trophy. Gentle squeezes only.", 6);
      story.ch = 5;
      story.step = "";
      toast("The Big Street Showcase: complete! The golden squishie trophy is in your bag", 5000);
      storyChime();
      // Everyone heads home (the shopkeepers pop back to their counters)
      show.cast.forEach(({ n }) => {
        n.onStage = false;
        if (n.counter) {
          n.goal = "counter";
          routinePlace(n, "counter", n.routine.counter.spots[0]);
          return;
        }
        n.goal = null;
        n.place = null;
        n.path = null;
        n.exit = [[HALL_X, hall.zf(2)], [HALL_X, hall.zf(-2.5)]];
        n.exitLane = LANE_S;
      });
      showHarp.visible = false;
      show = null;
      renderQuest();
      saveGame(true);
    }
    function updateShowcase(dt) {
      const t = gig ? gig.t : 99;
      while (show.stage < SHOW_BEATS.length && t >= SHOW_BEATS[show.stage][0]) {
        if (gig) SHOW_BEATS[show.stage][1]();
        show.stage++;
      }
      // Everybody bobs along; Freya leads the dance break and Stella plays her harp
      const live = !!gig;
      show.cast.forEach(({ n, y }, i) => {
        n.group.position.y = y + (live ? Math.abs(Math.sin(dogTime * 6 + i * 1.3)) * 0.16 : 0);
      });
      if (live && t >= 8 && t < 14) {
        const k = dogTime * 9;
        freya.doll.leftArm.rotation.x = -2.2 + Math.sin(k) * 0.7;
        freya.doll.rightArm.rotation.x = -2.2 - Math.sin(k) * 0.7;
        freya.group.rotation.y += dt * 3;
      } else if (live && t >= 14 && freya.group.rotation.y !== Math.PI) freya.group.rotation.y = Math.PI;
      if (live && t >= 24) {
        stella.doll.rightArm.rotation.x = -1.2 + Math.sin(dogTime * 10) * 0.25;
        stella.doll.leftArm.rotation.x = -1.0 - Math.sin(dogTime * 10) * 0.25;
      }
      if (!gig && !show.ended) {
        show.ended = true;
        showMural.visible = true;
        storyLater(3.5, () => storySay(stella, STORY.endStella, 6));
        storyLater(10, () => storySay(olivia, STORY.endOlivia, 6));
        storyLater(16, finishShowcase);
      }
    }

    function updateStory(dt) {
      for (let i = 0; i < storyQueue.length; i++) {
        storyQueue[i].wait -= dt;
        if (storyQueue[i].wait <= 0) {
          const job = storyQueue.splice(i, 1)[0];
          i--;
          job.fn();
        }
      }
      if (show) updateShowcase(dt);
      else if (showMural.visible !== (story.ch === 5)) showMural.visible = story.ch === 5;
      if (!story.ch || story.ch === 5) {
        if (questText === "" && story.ch) renderQuest();
        return;
      }
      questTick -= dt;
      if (questTick > 0) return;
      questTick = 0.5;
      const P = player.position, f = story.flags;
      if (story.ch === 1 && story.step === "book" && Math.abs(P.x - HALL_X) < 18 && P.z > hall.zf(0.6)) {
        margotSay("One Big Street Showcase, please. And everyone's invited!", 5);
        completeChapter(1, ["olivia", "stella"], "Chapter 1 complete! The Concert Hall is booked");
        storyLater(5, () => {
          say("winnie", dog, 2.3, "Winnie", "Woof! Woof!", 3);
          dogHappy = 2.2;
          toast("Winnie has been made the official showcase mascot", 3500);
        });
      }
      if (story.ch === 3) {
        if (story.outfit && !f.outfit && isWearing(WEAR_JEWELS) &&
            (story.outfit === "dress" ? isWearing(["dress"]) : isWearing(["top"]) && isWearing(["bottom"]))) {
          f.outfit = true;
          storyChanged("Showcase outfit sorted! Megan approves");
        }
        if (f.cheer && !f.caught && !talkingTo && !stella.walking &&
            Math.hypot(P.x - stella.group.position.x, P.z - stella.group.position.z) < 7.5) {
          f.caught = true;
          storySay(stella, "♪ Tiara on, never wrong, princess of the... ♪ Oh! Margot! You heard nothing.", 6);
          storyChanged();
        }
      }
      renderQuest();
    }

    // ==================================================================
    // Coco's house: over the road from her café, where she goes when the café is shut
    // ==================================================================
    const COCO_HOME_X = 340;
    const cocoHouse = makeBuilding(COCO_HOME_X, true, {
      W: 16, D: 12, name: "Coco's House", wall: M(0xd8f3e6), trim: trimWhite, floor: ["#dff7ef", "#fff6e8"],
      pitch: M(0x8a5a3c, 0.65), sign: "Coco", signBg: "#8a5a3c", signFg: "#fff1dc"
    });
    furnishHouse(cocoHouse, 0xd6408f);
    (function () {
      // A café owner's touches: a striped doormat, a little table with a plate of cookies, and a pot of mint by the door
      const matTex = makeTileTexture("#ff8fc0", "#ffffff");
      matTex.repeat.set(4, 1);
      addBox(2.4, 0.06, 1.2, COCO_HOME_X, 0.15, cocoHouse.zf(-1.0), new THREE.MeshStandardMaterial({ map: matTex, roughness: 0.8 }), { castShadow: false });
      cocoHouse.box(1.4, 0.9, 1.4, -3.2, 0.65, 4.2, cafeMint, { solid: true });
      cocoHouse.box(1.0, 0.05, 1.0, -3.2, 1.13, 4.2, trimWhite, { castShadow: false });
      for (let i = 0; i < 4; i++) {
        const ck = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.07, 14), M(0xc98a4b, 0.9));
        ck.position.set(COCO_HOME_X - 3.2 + (i % 2 ? 0.2 : -0.2), 1.2 + (i > 1 ? 0.06 : 0), cocoHouse.zf(4.2) + (i > 1 ? 0.08 : -0.15));
        scene.add(ck);
      }
      addBox(0.7, 0.7, 0.7, COCO_HOME_X + 3.0, 0.35, cocoHouse.zf(-1.0), cafeTrim, { solid: true });
      const mint = new THREE.Mesh(new THREE.SphereGeometry(0.6, 12, 10), bushMat);
      mint.position.set(COCO_HOME_X + 3.0, 1.1, cocoHouse.zf(-1.0));
      scene.add(mint);
    })();
    // Coco's day: behind the counter from 07:00 to 19:00, then home
    coco.routine.counter.approach = [[CAFE_X, 9.4], [CAFE_X, 4.6], [CAFE_X + 7.6, 3.4], [CAFE_X + 7.6, coco.home.z]];
    coco.routine.inside = {
      lane: LANE_S, approach: [[COCO_HOME_X, cocoHouse.zf(-2.4)], [COCO_HOME_X, cocoHouse.zf(2.2)]],
      yaw: Math.PI, spots: [[COCO_HOME_X + 0.6, cocoHouse.zf(5)]]
    };
    function cafeOpen() {
      return dayHour >= 7 && dayHour < 19;
    }
    // Coco only serves when she is actually behind her counter
    function cafeServing() {
      return coco.goal === "counter" && coco.place === "counter" && !!coco.arrived && !coco.onStage;
    }
    function cafeClosedText() {
      if (coco.onStage) return "Coco is on stage at the Concert Hall!";
      if (coco.jailed) return "Coco is in the cell at the Police Station today. Bail her out!";
      return cafeOpen() ? "Coco is on her way to the café. Back in a moment!" : "Coco's Café is closed. Coco is at home until 07:00";
    }

    // ==================================================================
    // Margot's family about town: Fat Daddy (her dad) and Mabel (her very tall big sister)
    // ==================================================================
    // A loop round the whole town: along the gardens, over the road, through the park and back
    const TOWN_LOOP = [[-60, 10.9], [20, 10.9], [100, 10.9], [180, 10.9], [260, 10.9], [350, 10.9], [430, 10.9], [410, 26.5], [436, 70],
      [400, 26.5], [250, 26.5], [180, 26.5], [90, 26.5], [28, 26.5], [-36, 26.5], [-50, 10.9]];
    const fatDaddy = makeNPC("fatdaddy", "Fat Daddy", {
      male: true, skin: "#d9a98b", top: 0x2c3e70, trousers: 0xb8a07a,
      hair: 0x4a2e1c, hairDeep: 0x2e1c10, hairFront: 0x4a2e1c, hairFront2: 0x4a2e1c, hairMinY: 2.92, locks: false
    }, 1.2, 0.2, 2.6, 0, "#a9d4ff");
    const mabel = makeNPC("mabel", "Mabel", {
      expr: "glam", eye: "#5b3a29", top: 0xc9a8f0, skirt: 0x1c1b20, lips: "#b0525e",
      hair: 0x17100e, hairDeep: 0x0b0707, hairFront: 0x241a17, hairFront2: 0x1c1412
    }, 125, 0, 26.5, Math.PI, "#e6d4ff");
    (function () {
      // Fat Daddy: a big round tummy, wide shoulders and a bushy beard
      const d = fatDaddy.doll;
      d.girthX = 1.5;
      d.girthZ = 1.7;
      d.torso.scale.x = 1.5;
      d.torso.scale.z = 0.72 * 1.7;
      d.leftArm.position.x = -0.72;
      d.rightArm.position.x = 0.72;
      const belly = new THREE.Mesh(sqBall, M(0x2c3e70, 0.65));
      belly.scale.set(1.5, 1.25, 1.45);
      belly.position.set(0, 1.5, 0.2);
      belly.castShadow = true;
      fatDaddy.group.add(belly);
      const beardMat = M(0x4a2e1c, 0.9);
      [[0, 2.2, 0.4, 0.27, 0.24, 0.22], [-0.27, 2.3, 0.36, 0.23, 0.24, 0.2], [0.27, 2.3, 0.36, 0.23, 0.24, 0.2],
       [-0.45, 2.46, 0.2, 0.16, 0.26, 0.2], [0.45, 2.46, 0.2, 0.16, 0.26, 0.2],
       [-0.13, 2.63, 0.56, 0.15, 0.05, 0.06], [0.13, 2.63, 0.56, 0.15, 0.05, 0.06]].forEach(([x, y, z, sx, sy, sz]) => {
        const tuft = new THREE.Mesh(sqBall, beardMat);
        tuft.scale.set(sx * 2, sy * 2, sz * 2);
        tuft.position.set(x, y, z);
        d.head.add(tuft);
      });
      fatDaddy.size = 0.92;
      fatDaddy.group.scale.setScalar(0.92);
      fatDaddy.pace = 1.4;
      fatDaddy.noFollow = "I can't keep up with you, love. You go on, I'm having a stroll.";

      // Mabel: a bit smaller than everybody else now, same as Dad and Holly, so she fits through doors like the rest of the family.
      mabel.size = 0.92;
      mabel.group.scale.setScalar(0.92);
      mabel.pace = 1.6;
      mabel.noFollow = "Go on without me, little sis, I'll catch you up!";

      // Their days. Fat Daddy strolls through town from 11:00 to 15:00, otherwise he is at home in Margot's house.
      // Mabel is out and about from late morning to early evening, then home for the night like everyone else.
      fatDaddy.homeYaw = 0;
      fatDaddy.exit = [];
      fatDaddy.routine = {
        wander: { lane: LANE_N, approach: [], yaw: 0, stroll: true, ring: true, spots: TOWN_LOOP, from: 11, to: 15, rest: "home" },
        home: { lane: LANE_N, approach: [[0, 8.4]], yaw: 0, spots: [[-3.5, -16.5]] }
      };
      mabel.homeYaw = Math.PI;
      mabel.exit = [];
      mabel.routine = {
        wander: { lane: LANE_S, approach: [], yaw: Math.PI, stroll: true, ring: true, spots: TOWN_LOOP.slice(9).concat(TOWN_LOOP.slice(0, 9)).reverse(), from: 10, to: 20, rest: "home" },
        home: { lane: LANE_N, approach: [[0, 8.4]], yaw: 0, spots: [[-9.5, -16]] }
      };

      VOICE_STYLE.fatdaddy = { male: true, pitch: 0.72, rate: 0.9, like: /george|arthur|daniel|thomas|uk english male/i };
      VOICE_STYLE.mabel = { pitch: 1.0, rate: 0.96, like: /serena|sonia|kate|hazel/i };
      VOICE_ORDER.push("fatdaddy", "mabel");
      loadVoices();
    })();
    Object.assign(PERSONAS, {
      fatdaddy: {
        own: true,
        noSquishie: "I haven't got any squishies, love. They're all in your room. Which needs tidying.",
        words: [
          [/\bpub\b|pint/, ["That's the one! Where is it? I've walked the whole street.", "A pub! Yes! Point me at it, love."]],
          [/boxing|\bbox\b|fight/, ["The boxing! When's it on? I need to be on the sofa by the first bell.", "Don't let me miss the boxing, love. What time is it on?"]],
          [/pamper|\bspa\b|nails|facial/, ["I hope you enjoyed your pamper, love. Did they do the cucumber on the eyes?", "Glad you enjoyed your pamper. You deserve a treat."]],
          [/tidy|my room|bedroom|mess/, ["Yes, your room! Tidy it, please. I found three squishies in my slipper.", "Tidy room first, then fun. Dad's rules."]],
          [/where are you going|what are you doing|where are you off/, ["Looking for the pub, love. Then home in time for the boxing."]]
        ],
        greet: ["Hello, Margot love! You haven't seen a pub round here, have you?", "There's my girl! Now then, where's the pub on this street?", "Margot! Just the person. When's the boxing on tonight?"],
        howareyou: ["Can't complain, love. Well, I could. There's no pub."],
        name: ["I'm your dad, you daft thing! Everyone round here calls me Fat Daddy."],
        thanks: ["You're welcome, love."],
        sorry: ["That's all right, love. Just tidy your room."],
        bye: ["See you later, love. Home in time for tea!", "Ta-ra, love. If you spot a pub, shout!"],
        joke: ["Why did the dad cross the road? To look for the pub. It wasn't there either."],
        age: ["Old enough to need a sit down."],
        yes: ["Good girl."],
        no: ["Hmm. Are you sure?"],
        why: ["Because I'm your dad and I said so."],
        question: ["Good question. Ask your sister.", "No idea, love. Do you know where the pub is, though?"],
        likeq: ["{w}? Not as much as a quiet sit down, love."],
        compliment: ["Aw, thanks love. You're not so bad yourself."],
        insult: ["Oi! Cheeky. Room. Tidy. Now."],
        night: ["It's late, love. Bed soon. And I've missed the boxing, haven't I?"],
        day: ["Lovely day for a stroll. Lovelier if it ended at a pub."],
        dad: ["That's me! Best dad in the world, apparently."],
        mabel: ["Have you seen Mabel? She's so tall now I get a sore neck talking to her."],
        oli: ["Is Oli winding you up again? I'll have a word."],
        wilfred: ["Tell your brother to turn that music down!"],
        holly: ["Holly says hello. She's doing a roast on Sunday."],
        coke: ["So THAT'S where my Diet Cokes keep going!"],
        bin: ["Yes! In the bin, please. Not next to the bin. IN the bin."],
        chickens: ["Have the chickens laid today? I fancy an egg sandwich."],
        dog: ["Hello Winnie! Who's a good girl? Not on my shoes, please."],
        music: ["Turn it down a bit, love. Actually, this one's quite good."],
        eminem: ["Is this the fast talking one? He should take a breath."],
        snoop: ["Now this one I can nod along to."],
        school: ["How was St John's today? Did you say thank you to Miss Garcia?"],
        homework: ["Homework first, then squishies. Dad's rules."],
        multiskills: ["Multi skills! I told everyone at work. So proud of you, love."],
        singer: ["I'll be in the front row at your concert, love. Clapping out of time."],
        concert: ["I'll be in the front row at your concert, love. Clapping out of time."],
        game: ["You made this whole game? Then why am I so round in it?"],
        food: ["Is there anywhere round here that does a pie?"],
        sport: ["Now you're talking. When's the boxing on?"],
        car: ["Mind how you go in that pink car. And no, I can't fit in it."],
        squishies: ["More squishies? Your room's full of them. Which reminds me: tidy it!"],
        sweets: ["Sweet shop Friday, is it? Go on then. Don't tell your teeth."],
        christmas: ["Christmas already? Have you seen the price of sprouts?"],
        house: ["It's a lovely house, love. It'd be lovelier with a tidy bedroom in it."],
        fallback: ["{w}, eh? Very good, love. Now, the pub?", "Is that right? Anyway, have you tidied your room?"],
        fallbackPlain: ["Is that right, love?", "Very good. Now, when's the boxing on?"],
        chatter: [
          "Have you tidied your room yet? I could barely open the door.",
          "I hope you enjoyed your pamper, love. You deserve it.",
          "Honestly, a whole street and not one pub. Who built this place?",
          "If you hear what time the boxing starts, give me a shout.",
          "And put your rubbish in the bin, please!"
        ],
        asks: [
          { q: "Have you tidied your room yet?", yes: "Really? I'll believe it when I see the carpet.", no: "Thought not. Go on, ten minutes and it's done.", any: ["I'll take that as a no. Ten minutes, love, that's all it needs."] },
          { q: "Did you enjoy your pamper?", yes: "Lovely. You deserve a treat, love.", no: "Oh no! We'll book you another one.", any: ["Glad to hear it, love. You deserve it."] },
          { q: "Do you know where the pub is?", yes: "Brilliant! Point me at it.", no: "No? A café, a squishie shop, even a concert hall, but no pub!", any: ["Hmm. I'll keep walking, then."] },
          { q: "Any idea when the boxing's on?", yes: "Good girl. I don't want to miss the first bell.", no: "Me neither. I'll ask Coco, she knows everything.", any: ["Right. I'd better be home early, just in case."] }
        ],
        chips: ["Where are you going, Dad?", "I had my pamper!"]
      },
      mabel: {
        own: true,
        noSquishie: "I don't carry squishies. No pockets. They'd ruin the outfit.",
        words: [
          [/\btall\b|height|giant|grow/, ["Twice as tall as everyone else, and twice as gorgeous.", "I just kept growing. The view up here is lovely. So am I."]],
          [/\bhair\b/, ["Long, dark and shiny. I brush it a hundred times a night.", "My hair? Thank you for noticing. Everyone does."]],
          [/beaut|pretty|gorgeous|stunning/, ["I'm so glad you noticed. It takes no effort at all.", "Thank you! You're pretty too, little sis. Nearly as pretty as me."]],
          [/come in|inside|front door|fit in/, ["I can't fit in any of the houses. I bumped my head on Stella's tower once."]]
        ],
        greet: ["Oh, hi Margot. Do I look amazing today, or do I look AMAZING?", "Margot! Down there! Is my hair shiny enough?", "Hey, little sis. I'm having an excellent face day."],
        howareyou: ["Gorgeous, thanks. Oh, you meant how do I feel? Also gorgeous."],
        name: ["I'm Mabel, your big sister. Very big sister."],
        thanks: ["You're welcome. Looking this good is a public service."],
        sorry: ["It's fine. I can't stay cross, it gives you wrinkles."],
        bye: ["Bye, little sis! Wave when you see my head over the rooftops."],
        joke: ["Why did the mirror smile? Because I walked past."],
        age: ["A lady never tells. Taller than my age, though. Definitely."],
        yes: ["Obviously."],
        no: ["Hm. Agree to disagree."],
        why: ["Because I'm fabulous. Next question."],
        question: ["Good question. Does my hair look all right, though?"],
        likeq: ["{w}? It's all right. Not as nice as my hair."],
        compliment: ["I know, right? But thank you. You're pretty too, little sis."],
        insult: ["Jealousy doesn't suit you, Margot."],
        night: ["Beauty sleep time. Not that I need it."],
        day: ["The sunlight is doing wonderful things for my hair right now."],
        mabel: ["Yes, that's me. Mabel. The tall, beautiful one."],
        dad: ["Dad's wandering about looking for a pub again."],
        oli: ["Oli is annoying, but at least he's shorter than me now."],
        dog: ["Winnie! I'd stroke you, but it's such a long way down."],
        fashion: ["I look good in everything. It's a gift."],
        jewellery: ["Earrings really bring out my cheekbones, don't you think?"],
        house: ["I can't fit in any of the houses. I bumped my head on Stella's tower once."],
        school: ["I'm at big school. The doors are taller there. Slightly."],
        chesterfield: ["Chesterfield school? My mate said she saw you there!"],
        squishies: ["Squishies are cute. Not as cute as me, but cute."],
        animals: ["The birds fly right past my face. I think they're admiring me."],
        music: ["I only like songs I look good dancing to. So, all of them."],
        singer: ["I'll watch your concert through the roof window. Best view in the house."],
        concert: ["I'll watch your concert through the roof window. Best view in the house."],
        car: ["I can't fit in your pink car. My legs would be in the boot."],
        sport: ["Basketball teams keep phoning me. I'm busy being beautiful."],
        fallback: ["{w}? Interesting. Anyway, back to my cheekbones.", "Mm-hm. Do you think this light suits me?"],
        fallbackPlain: ["Mm-hm. Do you think this light suits me?", "Sorry, I was admiring my reflection in that window."],
        chatter: [
          "My hair is literally the longest and shiniest on the street.",
          "I can see every roof from up here. None of them are as pretty as me.",
          "I can't fit through anyone's front door any more. Beauty needs space.",
          "The birds keep checking their reflection in my hair.",
          "Being this tall means everyone gets to see my face. You're welcome, street."
        ],
        asks: [
          { q: "Be honest, is my hair looking glossy today?", yes: "I knew it. Thank you.", no: "You must be looking at it from the wrong angle.", any: ["I'll take that as a yes."] },
          { q: "Do you think I'm the prettiest on the street?", yes: "Correct. You're a close second, little sis.", no: "Rude! I'm telling Dad.", any: ["I'll take that as a yes."] },
          { q: "Should I wear my hair up or down tomorrow?", any: ["Good shout. It looks fabulous either way, obviously."] }
        ],
        chips: ["You look beautiful", "Why are you so tall?"]
      }
    });

    // ==================================================================
    // Swap Shop: invite a neighbour to trade, put items on the table and agree a swap
    // ==================================================================
    // Items are "s:<squishie id>" or "c:<wardrobe id>" (handbags and jewellery).
    // greed: how hard a bargain they drive. fav: things they love (a "c:" entry means all accessories).
    const TRADERS = {
      olivia: { greed: 0.85, fav: ["s:orange"], stock: { "s:orange": 2, "s:strawberry": 1, "s:bun": 1 },
        hello: "Ooh, swapsies! Show me what you've got.", yes: "Deal! Best swap ever. Shake on it!", no: "Hmm, that's not quite fair on me. Add a little something?" },
      stella: { greed: 1.35, fav: ["s:unicorn", "s:crown", "c:jewel7"], stock: { "s:unicorn": 1, "s:panda": 1, "s:icecream": 1 },
        hello: "A trade? Very well. But my things are worth far more than yours.", yes: "Fine. Deal. Don't look so pleased.", no: "Is that a joke? A princess expects a better offer." },
      coco: { greed: 1, fav: ["s:doughnut"], stock: { "s:doughnut": 2, "s:icecream": 1 },
        hello: "♪ Swap shop, don't stop! ♪ What are we trading, lovely?", yes: "♪ Deal, deal, that's the real deal! ♪", no: "Ooh, not quite, lovely. Pop a bit more on the table." },
      dyer: { greed: 1.1, fav: ["s:panda"], stock: { "s:panda": 1, "s:cat": 1, "s:bun": 1, "s:doughnut": 1 },
        hello: "A trade between collectors. Excellent. Lay out your squishies.", yes: "A fair exchange. Handle it gently, please.", no: "I'm afraid it doesn't quite balance. A little more, perhaps?" },
      dotty: { greed: 0.95, fav: ["s:strawberry"], stock: { "s:strawberry": 1, "s:cat": 1, "s:doughnut": 1 },
        hello: "Swaps! I love swaps. Anything with dots on?", yes: "Deal! I'm going to paint a picture of it.", no: "Hmm, it needs a bit more. Like a painting with no dots." },
      poppy: { greed: 0.95, fav: ["s:bun"], stock: { "s:bun": 1, "s:strawberry": 1, "s:icecream": 1 },
        hello: "A swap? Lovely! Let me wipe the soil off my hands.", yes: "That's a deal. I'll keep it on the windowsill.", no: "Ooh, I'm not sure that's quite even. One more thing?" },
      freya: { greed: 1, fav: ["s:icecream"], stock: { "s:orange": 1, "s:icecream": 1, "s:cat": 1 },
        hello: "Trade time! Quick, before my next lap.", yes: "Deal! High five!", no: "Nope, not a fair race. Add something!" },
      megan: { greed: 1.1, fav: ["c:"], stock: { "c:bag2": 1, "c:jewel4": 1, "s:bun": 1 },
        hello: "A swap? Darling, show me the accessories.", yes: "Deal! That is SO my colour.", no: "Mm, not up to my standards yet. Add a little sparkle?" },
      eve: { greed: 0.9, fav: ["s:cat"], stock: { "s:cat": 2, "s:panda": 1 },
        hello: "A swap... okay. I've got tiny ones.", yes: "Deal. I'll look after it. Promise.", no: "Um... that's not quite enough. Sorry." },
      mabel: { greed: 1.2, fav: ["c:"], stock: { "c:jewel3": 1, "c:jewel5": 1, "c:bag0": 1 },
        hello: "Swaps? Only if it makes me even prettier.", yes: "Deal. It'll look gorgeous on me. Everything does.", no: "That's not enough for something this pretty. Try again, little sis." },
      fatdaddy: { refuse: "Nothing to swap, love, unless you want my car keys. And tidy your room!" }
    };
    const tradePanel = document.getElementById("tradePanel");
    const tradeMineEl = document.getElementById("tradeMine");
    const tradeTheirsEl = document.getElementById("tradeTheirs");
    const tradeFillEl = document.getElementById("tradeFill");
    const tradeMsgEl = document.getElementById("tradeMsg");
    let trade = null;
    social.trade = {};       // what each neighbour has to swap
    social.tradeDay = {};
    social.swaps = 0;

    function tradeInfo(key) {
      const id = key.slice(2);
      if (key.charAt(0) === "s") {
        const q = SQUISHIES[id];
        return q ? { icon: q.icon, name: squishName(id), value: q.price || 100 } : null;
      }
      const c = CATALOG[id];
      return c ? { icon: c.icon, name: c.name, value: c.price } : null;
    }
    function tradeMyItems(all) {
      const out = {};
      for (const id in squishieBag) if (all || !SQUISHIES[id].keep) out["s:" + id] = squishieBag[id];
      for (const id in closet) if (CATALOG[id] && CATALOG[id].gift) out["c:" + id] = closet[id];
      return out;
    }
    function tradeTheirItems(npc) {
      const T = TRADERS[npc.id];
      let stock = social.trade[npc.id];
      if (!stock) stock = social.trade[npc.id] = Object.assign({}, T.stock);
      // A neighbour who is running low finds one more thing to swap each new day
      if (social.tradeDay[npc.id] !== dayCount) {
        if (social.tradeDay[npc.id] !== undefined && Object.keys(stock).length < 2) {
          const keys = Object.keys(T.stock);
          const k = keys[dayCount % keys.length];
          stock[k] = (stock[k] || 0) + 1;
        }
        social.tradeDay[npc.id] = dayCount;
      }
      for (const k in stock) if (!tradeInfo(k) || stock[k] <= 0) delete stock[k];
      return stock;
    }
    function tradeStockAdd(npc, key) {
      if (!TRADERS[npc.id] || TRADERS[npc.id].refuse) return;
      const stock = tradeTheirItems(npc);
      stock[key] = (stock[key] || 0) + 1;
    }
    function tradeLoves(npc, key) {
      return TRADERS[npc.id].fav.some((f) => f === key || (f.length === 2 && key.indexOf(f) === 0));
    }
    // How the neighbour weighs it up: what they would get against what they would give
    function tradeScore() {
      const npc = trade.npc, T = TRADERS[npc.id];
      let got = 0, need = 0;
      for (const k in trade.mine) got += tradeInfo(k).value * (tradeLoves(npc, k) ? 1.6 : 1);
      for (const k in trade.theirs) need += tradeInfo(k).value * (tradeLoves(npc, k) ? 1.4 : 1);
      need *= T.greed * (1 - 0.08 * friendTier(npc));
      return { got, need };
    }
    function tradeEntries() {
      const mine = Object.keys(tradeMyItems()), theirs = Object.keys(tradeTheirItems(trade.npc));
      return mine.map((k) => ({ side: "m", key: k })).concat(theirs.map((k) => ({ side: "t", key: k })), [{ btn: "offer" }, { btn: "close" }]);
    }
    function renderTrade() {
      if (!trade) return;
      const npc = trade.npc;
      const entries = tradeEntries();
      if (trade.sel >= entries.length) trade.sel = 0;
      document.getElementById("tradeTitle").textContent = "Swap Shop · Margot and " + npc.name;
      document.getElementById("tradeTheirHead").textContent = npc.name + " gives";
      const fill = (el, side, items, chosen, empty) => {
        el.textContent = "";
        const keys = Object.keys(items);
        keys.forEach((k, i) => {
          const info = tradeInfo(k);
          const idx = entries.findIndex((e) => e.side === side && e.key === k);
          const row = document.createElement("div");
          row.className = "shopRow" + (chosen[k] ? " wearing" : "") + (usingPad && idx === trade.sel ? " selected" : "");
          const ic = document.createElement("span");
          ic.className = "icon";
          ic.textContent = info.icon;
          const nm = document.createElement("span");
          nm.textContent = (side === "m" && i < 9 ? (i + 1) + ". " : "") + info.name + (items[k] > 1 ? " x" + items[k] : "") + (side === "t" && tradeLoves(npc, k) ? " ♥" : "");
          const st = document.createElement("span");
          st.className = "price";
          st.textContent = chosen[k] ? "on the table" : "";
          row.appendChild(ic);
          row.appendChild(nm);
          row.appendChild(st);
          row.addEventListener("click", () => tradeToggle(side, k));
          el.appendChild(row);
        });
        if (!keys.length) {
          const none = document.createElement("div");
          none.className = "shopHint";
          none.textContent = empty;
          el.appendChild(none);
        }
      };
      fill(tradeMineEl, "m", tradeMyItems(), trade.mine, "Nothing to swap yet. Squish Squish sells squishies, and Pandota and Primarny sell jewellery and handbags.");
      fill(tradeTheirsEl, "t", tradeTheirItems(npc), trade.theirs, npc.name + " has nothing left to swap today.");
      // The deal meter: how happy the neighbour is with the swap on the table
      const sc = tradeScore();
      const both = sc.need > 0 && sc.got > 0;
      const ratio = both ? Math.min(1, sc.got / sc.need) : 0;
      tradeFillEl.style.width = Math.round(ratio * 100) + "%";
      tradeFillEl.style.background = ratio >= 1 ? "#7fe0a0" : ratio > 0.7 ? "#ffd76a" : "#ff6b7d";
      document.getElementById("tradeMeterText").textContent = !both ? "Put something on both sides of the table"
        : ratio >= 1 ? npc.name + " likes this swap!" : ratio > 0.7 ? npc.name + " is nearly happy..." : npc.name + " wants more for that";
      tradeMsgEl.textContent = trade.msg ? npc.name + ": " + trade.msg : "";
      const offerBtn = document.getElementById("tradeOfferBtn"), closeBtn = document.getElementById("tradeCloseBtn");
      offerBtn.className = "btn" + (usingPad && entries[trade.sel].btn === "offer" ? " padSel" : "");
      closeBtn.className = "btn" + (usingPad && entries[trade.sel].btn === "close" ? " padSel" : "");
      document.getElementById("tradeHint").textContent = usingPad
        ? "D-Pad to move · X to pick · B to finish"
        : "Click items (or press 1-9 for yours) to put them on the table · Esc to finish";
    }
    function tradeSay(text) {
      trade.msg = text;
      npcSay(trade.npc, text, 5);
    }
    // Invite a neighbour to swap. Returns what they say.
    function openTrade(npc) {
      const T = TRADERS[npc.id];
      if (!T) return null;
      if (T.refuse) return T.refuse;
      if (trade) return T.hello;
      closeShop();
      toggleBag(false);
      if (wardrobeOpen) toggleWardrobe(false);
      if (decorOpen) toggleDecor(false);
      trade = { npc, mine: {}, theirs: {}, sel: 0, msg: T.hello };
      tradePanel.style.display = "block";
      chatInput.blur();
      renderTrade();
      return T.hello;
    }
    function closeTrade() {
      if (!trade) return;
      trade = null;
      tradePanel.style.display = "none";
    }
    function tradeToggle(side, key) {
      if (!trade) return;
      const set = side === "m" ? trade.mine : trade.theirs;
      if (set[key]) delete set[key];
      else if (Object.keys(set).length >= 4) {
        toast("Four things each is plenty for one swap");
        return;
      } else set[key] = true;
      trade.msg = "";
      renderTrade();
    }
    function tradeToggleMine(i) {
      if (!trade) return;
      const keys = Object.keys(tradeMyItems());
      if (keys[i]) tradeToggle("m", keys[i]);
    }
    function tradeOffer() {
      if (!trade) return;
      const npc = trade.npc, T = TRADERS[npc.id];
      const mine = Object.keys(trade.mine), theirs = Object.keys(trade.theirs);
      if (!mine.length || !theirs.length) {
        trade.msg = "";
        toast("Put something on both sides of the table first");
        renderTrade();
        return;
      }
      const sc = tradeScore();
      if (sc.got < sc.need) {
        // Not enough: they suggest the best single thing they would swap for what is on the table
        let best = null, bestValue = 0;
        for (const k in tradeTheirItems(npc)) {
          const v = tradeInfo(k).value;
          const cost = v * (tradeLoves(npc, k) ? 1.4 : 1) * T.greed * (1 - 0.08 * friendTier(npc));
          if (cost <= sc.got && v > bestValue) {
            best = k;
            bestValue = v;
          }
        }
        if (best) {
          trade.theirs = {};
          trade.theirs[best] = true;
          tradeSay(T.no + " I'd swap my " + tradeInfo(best).name.toLowerCase() + " for that, though.");
        } else tradeSay(T.no);
        renderTrade();
        return;
      }
      // Agreed: the items change hands
      const before = friendTier(npc);
      const stock = tradeTheirItems(npc);
      mine.forEach((k) => {
        const id = k.slice(2);
        if (k.charAt(0) === "s") takeSquishie(id);
        else {
          closet[id]--;
          if (closet[id] <= 0) {
            delete closet[id];
            const slot = wearSlot(CATALOG[id]);
            if (worn[slot] === id) delete worn[slot];
          }
        }
        stock[k] = (stock[k] || 0) + 1;
      });
      theirs.forEach((k) => {
        const id = k.slice(2);
        stock[k]--;
        if (stock[k] <= 0) delete stock[k];
        if (k.charAt(0) === "s") addSquishie(id);
        else addCloset(id, false);
      });
      applyMargotOutfit();
      renderBag();
      social.swaps = (social.swaps || 0) + 1;
      spawnHeart(npc.group.position.x, npc.group.position.y + 4.2 * (npc.size || 1), npc.group.position.z);
      spawnHeart(player.position.x, player.position.y + 4, player.position.z);
      tone("triangle", 660, 990, 0.2, 0.12);
      tone("triangle", 990, 1320, 0.25, 0.12, 0.18);
      toast("Swap agreed with " + npc.name + "! You got " + theirs.map((k) => tradeInfo(k).name.toLowerCase()).join(" and "), 3500);
      trade.mine = {};
      trade.theirs = {};
      tradeSay(T.yes);
      logChat(npc.name, T.yes);
      addChatPoints(npc, 2);
      tierCheck(npc, before);
      renderTrade();
    }
    function tradeMove(step, column) {
      if (!trade) return;
      const entries = tradeEntries();
      if (column) {
        // Left and right hop between Margot's column and the neighbour's
        const now = entries[trade.sel];
        const want = now.side === "m" ? "t" : "m";
        const i = entries.findIndex((e) => e.side === want);
        if (i >= 0) trade.sel = i;
      } else trade.sel = (trade.sel + step + entries.length) % entries.length;
      renderTrade();
    }
    function tradePress() {
      if (!trade) return;
      const e = tradeEntries()[trade.sel];
      if (!e) return;
      if (e.btn === "offer") tradeOffer();
      else if (e.btn === "close") closeTrade();
      else tradeToggle(e.side, e.key);
    }
    document.getElementById("tradeOfferBtn").addEventListener("click", tradeOffer);
    document.getElementById("tradeCloseBtn").addEventListener("click", closeTrade);

    // ==================================================================
    // Margot's display cabinet in the Great Room: 20 squishies and 5 other small treasures on show
    // ==================================================================
    const CAB = { squishies: 20, small: 5 };
    const CAB_SHELF_Y = [0.78, 1.63, 2.48, 3.33, 4.18];
    const cabinet = [];            // first cabinet: what is on display, as "s:<squishie>" or "c:<handbag or jewellery>"
    const cabinet2 = [];           // second cabinet
    // Two cabinets: one on the back wall, one on the left-hand wall (turned to face into the room)
    const CABINETS = [
      { x: -4, z: -21.3, rot: 0, items: cabinet, sign: "My Collection" },
      { x: -17.3, z: -16, rot: Math.PI / 2, items: cabinet2, sign: "More Treasures" }
    ];
    CABINETS.forEach((c) => {
      const g = new THREE.Group();
      g.position.set(c.x, 0, c.z);
      g.rotation.y = c.rot;
      scene.add(g);
      const box = (w, h, d, x, y, z, mat, shadow) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
        m.position.set(x, y, z);
        m.castShadow = !!shadow;
        m.receiveShadow = true;
        g.add(m);
      };
      box(9.5, 5.0, 0.12, 0, 2.7, -0.42, cabinetPink);                        // back
      box(0.15, 5.0, 0.9, -4.7, 2.7, 0, trimWhite, true);                     // sides
      box(0.15, 5.0, 0.9, 4.7, 2.7, 0, trimWhite, true);
      box(9.5, 0.5, 0.9, 0, 0.45, 0, cabinetPink, true);                      // plinth
      box(9.55, 0.16, 0.95, 0, 5.2, 0, trimWhite, true);                      // top
      CAB_SHELF_Y.forEach((y) => box(9.3, 0.07, 0.86, 0, y - 0.04, 0, trimWhite));
      box(9.3, 4.5, 0.04, 0, 2.95, 0.45, glassMat);                           // glass front
      const sign = makeSignBoard([c.sign], 3.4, 0.5, "#ffffff", "#d6408f", 64, 0, 5.0, 0.5, false);
      g.add(sign);
      c.models = new THREE.Group();
      g.add(c.models);
      // The spot Margot stands at to open it, and a solid box so she cannot walk through it
      c.frontX = c.x + Math.sin(c.rot) * 1.2;
      c.frontZ = c.z + Math.cos(c.rot) * 1.2;
      const along = c.rot ? 0.5 : 4.8, across = c.rot ? 4.8 : 0.5;
      colliders.push({ minX: c.x - along, maxX: c.x + along, minY: 0.2, maxY: 5.3, minZ: c.z - across, maxZ: c.z + across, active: true });
    });
    let cabCur = CABINETS[0];      // the cabinet that is open (or was last opened)
    const cabGold = new THREE.MeshStandardMaterial({ color: 0xf7d060, metalness: 0.75, roughness: 0.25 });
    // A small model of anything that can go in the cabinet, standing on y = 0
    function makeDisplayItem(key) {
      const id = key.slice(2);
      if (key.charAt(0) === "s" && (SQUISH_SHOP.indexOf(id) >= 0 || ARCADE_SQUISHIE_BY_THEME.indexOf(id) >= 0)) {
        const m = makeSquishie(id);
        m.scale.setScalar(id === "unicorn" ? 0.6 : 0.62);
        return m;
      }
      const g = new THREE.Group();
      const add = (geo, mat, x, y, z) => {
        const m = new THREE.Mesh(geo, mat);
        m.position.set(x, y, z);
        g.add(m);
        return m;
      };
      const crown = (mat, y) => {
        add(new THREE.TorusGeometry(0.24, 0.04, 8, 20), mat, 0, y, 0).rotation.x = Math.PI / 2;
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * Math.PI * 2;
          add(new THREE.ConeGeometry(0.06, 0.24, 8), mat, Math.sin(a) * 0.24, y + 0.14, Math.cos(a) * 0.24);
        }
      };
      if (key === "s:crown") crown(cabGold, 0.08);
      else if (key === "s:autograph") {
        // A signed card on a little stand
        add(new THREE.BoxGeometry(0.42, 0.52, 0.03), trimWhite, 0, 0.3, 0).rotation.x = -0.2;
        add(new THREE.BoxGeometry(0.3, 0.03, 0.035), cabGold, 0, 0.2, 0.03).rotation.x = -0.2;
        add(new THREE.BoxGeometry(0.2, 0.03, 0.035), M(0x9a6a43), 0, 0.38, 0.0).rotation.x = -0.2;
      } else if (key === "s:goldteddy") {
        [[0, 0.2, 0, 0.19], [0, 0.48, 0, 0.14], [-0.11, 0.6, 0, 0.055], [0.11, 0.6, 0, 0.055], [-0.2, 0.25, 0.05, 0.07], [0.2, 0.25, 0.05, 0.07]].forEach(([x, y, z, r]) => {
          add(sqBall, cabGold, x, y, z).scale.setScalar(r * 2);
        });
      }
      else if (key === "s:trophy") {
        add(new THREE.BoxGeometry(0.34, 0.1, 0.34), cabGold, 0, 0.05, 0);
        add(new THREE.CylinderGeometry(0.05, 0.08, 0.18, 10), cabGold, 0, 0.19, 0);
        add(new THREE.CylinderGeometry(0.24, 0.1, 0.32, 16), cabGold, 0, 0.44, 0);
        [-1, 1].forEach((s) => (add(new THREE.TorusGeometry(0.1, 0.025, 6, 12), cabGold, s * 0.26, 0.46, 0)));
      } else {
        const item = CATALOG[id];
        if (!item) return g;
        const shiny = new THREE.MeshStandardMaterial({ color: item.hex, metalness: item.kind === "bag" ? 0 : 0.75, roughness: item.kind === "bag" ? 0.6 : 0.25 });
        if (item.kind === "bracelet") add(new THREE.TorusGeometry(0.2, 0.045, 8, 20), shiny, 0, 0.24, 0).rotation.x = 0.35;
        else if (item.kind === "earrings") {
          [-0.13, 0.13].forEach((ox) => {
            add(new THREE.CylinderGeometry(0.012, 0.012, 0.3, 6), cabGold, ox, 0.15, 0);
            add(new THREE.SphereGeometry(0.085, 10, 8), shiny, ox, 0.34, 0);
          });
        } else if (item.kind === "necklace") {
          add(new THREE.TorusGeometry(0.22, 0.028, 8, 22), shiny, 0, 0.27, 0).rotation.x = 0.3;
          add(new THREE.SphereGeometry(0.07, 10, 8), shiny, 0, 0.06, 0.07);
        } else if (item.kind === "tiara") crown(shiny, 0.08);
        else {
          add(new THREE.BoxGeometry(0.5, 0.36, 0.2), shiny, 0, 0.18, 0);
          add(new THREE.TorusGeometry(0.16, 0.028, 8, 16, Math.PI), shiny, 0, 0.36, 0);
          add(new THREE.SphereGeometry(0.045, 8, 6), cabGold, 0, 0.24, 0.11);
        }
      }
      return g;
    }
    function cabinetCount(type, cab) {
      const items = (cab || cabCur).items;
      let n = 0;
      for (let i = 0; i < items.length; i++) if (items[i].charAt(0) === type) n++;
      return n;
    }
    // Lay everything out on the shelves: squishies on four shelves of five, small treasures along the top
    function rebuildCabinet(cab) {
      cab = cab || cabCur;
      const cabinetModels = cab.models;
      while (cabinetModels.children.length) cabinetModels.remove(cabinetModels.children[0]);
      const rows = [2, 1, 3, 0];   // eye level first
      let s = 0, c = 0;
      cab.items.forEach((key) => {
        const m = makeDisplayItem(key);
        let col, y;
        if (key.charAt(0) === "s") {
          col = s % 5;
          y = CAB_SHELF_Y[rows[Math.floor(s / 5) % 4]];
          s++;
        } else {
          col = c % 5;
          y = CAB_SHELF_Y[4];
          c++;
        }
        m.position.set(-3.6 + col * 1.8, y, 0.02);
        cabinetModels.add(m);
      });
    }
    const cabinetPanel = document.getElementById("cabinetPanel");
    const cabBagEl = document.getElementById("cabBag");
    const cabShowEl = document.getElementById("cabShow");
    let cabinetOpen = false;
    let cabSel = 0;
    let cabAdded = false;
    function cabinetShown() {
      const out = {};
      cabCur.items.forEach((k) => (out[k] = (out[k] || 0) + 1));
      return out;
    }
    function cabinetEntries() {
      return Object.keys(tradeMyItems(true)).map((k) => ({ side: "b", key: k }))
        .concat(Object.keys(cabinetShown()).map((k) => ({ side: "c", key: k })), [{ btn: "close" }]);
    }
    function renderCabinet() {
      if (!cabinetOpen) return;
      const entries = cabinetEntries();
      if (cabSel >= entries.length) cabSel = 0;
      const fill = (el, side, items, empty) => {
        el.textContent = "";
        const keys = Object.keys(items);
        keys.forEach((k) => {
          const info = tradeInfo(k);
          const idx = entries.findIndex((e) => e.side === side && e.key === k);
          const row = document.createElement("div");
          row.className = "shopRow" + (usingPad && idx === cabSel ? " selected" : "");
          const ic = document.createElement("span");
          ic.className = "icon";
          ic.textContent = info.icon;
          const nm = document.createElement("span");
          nm.textContent = info.name + (items[k] > 1 ? " x" + items[k] : "");
          const st = document.createElement("span");
          st.className = "price";
          st.textContent = side === "b" ? "display →" : "← take back";
          row.appendChild(ic);
          row.appendChild(nm);
          row.appendChild(st);
          row.addEventListener("click", () => (side === "b" ? cabinetPut(k) : cabinetTake(k)));
          el.appendChild(row);
        });
        if (!keys.length) {
          const none = document.createElement("div");
          none.className = "shopHint";
          none.textContent = empty;
          el.appendChild(none);
        }
      };
      fill(cabBagEl, "b", tradeMyItems(true), "Nothing in your bag to display. Squish Squish, Pandota and Primarny sell things for the cabinet.");
      fill(cabShowEl, "c", cabinetShown(), "The shelves are empty. Click something in your bag to put it on display.");
      document.getElementById("cabShowHead").textContent = "On display · " + cabinetCount("s") + " of " + CAB.squishies + " squishies, " + cabinetCount("c") + " of " + CAB.small + " treasures";
      document.getElementById("cabCloseBtn").className = "btn" + (usingPad && entries[cabSel].btn ? " padSel" : "");
      document.getElementById("cabHint").textContent = usingPad ? "D-Pad to move · X to pick · B to close" : "Click to move things in and out · Esc to close";
    }
    function cabinetPut(key) {
      const squish = key.charAt(0) === "s";
      const id = key.slice(2);
      if (squish ? cabinetCount("s") >= CAB.squishies : cabinetCount("c") >= CAB.small) {
        toast(squish ? "The squishie shelves are full: 20 on display!" : "The top shelf is full: 5 treasures on display", 2600);
        return;
      }
      if (squish) {
        if (!takeSquishie(id)) return;
      } else {
        if (!closet[id]) return;
        closet[id]--;
        if (closet[id] <= 0) {
          delete closet[id];
          const slot = wearSlot(CATALOG[id]);
          if (worn[slot] === id) delete worn[slot];
          applyMargotOutfit();
        }
        renderBag();
      }
      cabCur.items.push(key);
      cabAdded = true;
      rebuildCabinet();
      renderCabinet();
    }
    function cabinetTake(key) {
      const i = cabCur.items.lastIndexOf(key);
      if (i < 0) return;
      cabCur.items.splice(i, 1);
      if (key.charAt(0) === "s") addSquishie(key.slice(2));
      else addCloset(key.slice(2), false);
      rebuildCabinet();
      renderCabinet();
    }
    function openCabinet(cab) {
      cabCur = cab || CABINETS[0];
      closeShop();
      toggleBag(false);
      if (wardrobeOpen) toggleWardrobe(false);
      if (decorOpen) toggleDecor(false);
      if (talkingTo) endConvo();
      cabinetOpen = true;
      cabAdded = false;
      cabSel = 0;
      cabinetPanel.style.display = "block";
      document.getElementById("cabTitle").textContent = cabCur.sign;
      renderCabinet();
    }
    function closeCabinet() {
      if (!cabinetOpen) return;
      cabinetOpen = false;
      cabinetPanel.style.display = "none";
      if (cabAdded) margotSay(cabCur.items.length >= 10 ? "My collection looks amazing!" : "That looks lovely on the shelf.", 3);
    }

    // ---- The Arcade's Penny Falls machine: a real page in an iframe, kept in
    // sync with Margot's actual coins and squishie bag over postMessage ----
    const arcadePanel = document.getElementById("arcadePanel");
    const arcadeFrame = document.getElementById("arcadeFrame");
    let arcadeOpen = false;
    function sendArcadeBalance() {
      if (arcadeOpen && arcadeFrame && arcadeFrame.contentWindow) {
        arcadeFrame.contentWindow.postMessage({ source: "margotWorld", type: "coins", coins }, "*");
      }
    }
    window.addEventListener("message", (e) => {
      const d = e.data;
      // Both arcade machines (Penny Falls and the Seaside Claw Machine) share this
      // one bridge, since only one is ever open in the iframe at a time.
      if (!d || (d.source !== "pennyFalls" && d.source !== "seasideClaw") || !arcadeOpen || !arcadeFrame || e.source !== arcadeFrame.contentWindow) return;
      if (d.type === "ready") sendArcadeBalance();
      else if (d.type === "spend") {
        coins = Math.max(0, coins - (Number(d.amount) || 0));
        renderHotbar();
      } else if (d.type === "win") {
        if (d.amount) {
          coins += Number(d.amount) || 0;
          renderHotbar();
        }
        if (d.kind === "squishy" && typeof d.theme === "number") {
          addSquishie(ARCADE_SQUISHIE_BY_THEME[d.theme] || ARCADE_SQUISHIE_BY_THEME[0]);
          renderBag();
          toast("Squishie won! It's in your Bag.", 2400);
        }
      }
    });
    let arcadeOpenPos = ARCADE_MACHINE; // which machine's position to measure "walked away" against
    function openArcade(src, title, pos) {
      closeShop();
      toggleBag(false);
      if (wardrobeOpen) toggleWardrobe(false);
      if (decorOpen) toggleDecor(false);
      if (talkingTo) endConvo();
      releaseControls(); // the iframe is about to take the keyboard/mouse focus
      arcadeOpen = true;
      arcadeOpenPos = pos || ARCADE_MACHINE;
      arcadePanel.style.display = "block";
      arcadeFrame.title = title || "Penny Falls";
      arcadeFrame.src = src || "arcade/penny-falls.html";
    }
    function closeArcade() {
      if (!arcadeOpen) return;
      arcadeOpen = false;
      arcadePanel.style.display = "none";
      arcadeFrame.src = "about:blank";
      releaseControls(); // clear anything left stuck from while the iframe had focus
      renderer.domElement.focus();
    }
    document.getElementById("arcadeCloseBtn").addEventListener("click", closeArcade);
    function cabinetMove(step, column) {
      const entries = cabinetEntries();
      if (column) {
        const want = entries[cabSel].side === "b" ? "c" : "b";
        const i = entries.findIndex((e) => e.side === want);
        if (i >= 0) cabSel = i;
      } else cabSel = (cabSel + step + entries.length) % entries.length;
      renderCabinet();
    }
    function cabinetPress() {
      const e = cabinetEntries()[cabSel];
      if (!e) return;
      if (e.btn) closeCabinet();
      else if (e.side === "b") cabinetPut(e.key);
      else cabinetTake(e.key);
    }
    document.getElementById("cabCloseBtn").addEventListener("click", closeCabinet);

    // ==================================================================
    // Holly: Dad's other half. Blonde, cheerful, very Scouse, and out for a mooch round town like Dad
    // ==================================================================
    const holly = makeNPC("holly", "Holly", {
      expr: "glam", eye: "#3f7fb5", skin: "#f1cdb5", top: 0xff5fa2, trousers: 0x4f79b8, lips: "#d6408f",
      hair: 0xe8cf90, hairDeep: 0xcdb06a, hairFront: 0xf7e7b4, hairFront2: 0xf0dca0
    }, -2.2, 0.2, 3.4, 0, "#ffd1e3");
    (function () {
      holly.size = 0.92;                         // a bit smaller than the other characters, same as Dad and Mabel
      holly.group.scale.setScalar(0.92);
      holly.pace = 1.3;
      holly.homeYaw = 0;
      holly.exit = [];
      // Out and about from 10:00 to 16:00 (the same loop as Dad, starting from the far end), otherwise at home
      holly.routine = {
        wander: { lane: LANE_N, approach: [], yaw: 0, stroll: true, ring: true, spots: TOWN_LOOP.slice(4).concat(TOWN_LOOP.slice(0, 4)), from: 10, to: 16, rest: "home" },
        home: { lane: LANE_N, approach: [[0, 8.4]], yaw: 0, spots: [[5.5, -16]] }
      };
      VOICE_STYLE.holly = { pitch: 1.06, rate: 1.1, like: /sonia|kate|libby|hazel/i };
      VOICE_ORDER.push("holly");
      loadVoices();
      TRADERS.holly = { greed: 0.95, fav: ["c:"], stock: { "c:bag8": 1, "c:jewel1": 1, "s:strawberry": 1 },
        hello: "Swapsies? Go 'ed then, love. Show us what ya got.", yes: "Is right! Boss swap, that. Ta, love!", no: "Ah, 'ey, behave! Ya'll have to do better than that, queen." };
    })();
    PERSONAS.holly = {
      own: true,
      // Holly can come along as a companion
      followYes: "Go 'ed then, love! I'll come with ya. Lead the way, queen!",
      followNo: "Sound, love. I'll have a little sit down here. Ta-ra for now!",
      walk: ["{n}, come 'ed, keep up, love!", "Is right! Boss day for a walk, this."],
      noSquishie: "I've not got any squishies on me, love. Just me lippy and me keys.",
      words: [
        [/say something|scouse|liverpool|accent/, ["Sound as a pound, la! Come 'ed, it's boss, that. Is right!", "Scouse and proud, love! Best city in the world, Liverpool."]],
        [/pamper|nails|\bspa\b|facial/, ["Did ya enjoy yer pamper, love? Yer nails look dead nice.", "A pamper! Boss. Ya deserve it, queen."]],
        [/roast|sunday|dinner/, ["I'm doin' a boss roast on Sunday, love. Loads of gravy."]],
        [/what are you up to|where are you going|what are you doing/, ["Just havin' a mooch round the shops, love.", "Lookin' for yer dad, love. He'll be lookin' for a pub, the big soft lad."]]
      ],
      greet: ["Alright, Margot love! Y'alright?", "'Ey, there she is! Come 'ed, give us a hug.", "Hiya, queen! Boss to see ya."],
      howareyou: ["Sound as a pound, love. Yerself?", "I'm made up, me. Sun's out and everythin'."],
      name: ["It's Holly, ya soft thing! Yer dad's Holly."],
      thanks: ["Ta, love. You're a little star, you are."],
      sorry: ["Ah, don't be daft, love. It's nothin'."],
      bye: ["Ta-ra, love! See ya later.", "In a bit, queen. Mind how ya go!"],
      joke: ["Why did the Scouser take a ladder to the chippy? 'Cos the prices were dead high!"],
      age: ["'Ey, cheeky! Ya never ask a lady that, love."],
      yes: ["Is right!", "Boss, that."],
      no: ["Ah, 'ey. Go 'ed then, suit yerself."],
      why: ["'Cos I said so, love. And 'cos it's boss."],
      question: ["Ooh, I haven't a clue, love. Ask yer dad.", "Dunno, queen. What d'you reckon?"],
      likeq: ["{w}? Ah, I love that, me. Dead good."],
      compliment: ["Ah, 'ey, stop it! Ya'll have me blushin', love.", "Aww, you're dead sweet, you."],
      insult: ["'Ey! Less of that, cheeky. I'll be tellin' yer dad."],
      night: ["It's gettin' dead late, love. Up them stairs to bed!"],
      day: ["Gorgeous day, isn't it? I'm made up with this weather."],
      holly: ["That's me, love! The one and only."],
      dad: ["Have ya seen yer dad? He's wanderin' round lookin' for a pub again, the big soft lad."],
      mabel: ["Your Mabel's dead tall now, isn't she? I get a crick in me neck."],
      oli: ["Is your Oli windin' ya up again? Tell him Holly said behave."],
      wilfred: ["Tell yer brother to turn that music down, love. Me ears!"],
      chickens: ["Them chickens of yours are boss. Any eggs for me brekkie?"],
      dog: ["Ahh, look at Winnie! Come 'ed, girl. Who's dead gorgeous?"],
      music: ["Ooh, I love a good tune, me. Turn it up, love!"],
      school: ["How was school, love? Did ya learn loads?"],
      homework: ["Get yer homework done, then we'll have a brew and a biccy."],
      multiskills: ["Multi skills! I'm dead proud of ya, love. Made up!"],
      singer: ["You've got a boss voice, you. I'll be screamin' at the front!"],
      concert: ["You've got a boss voice, you. I'll be screamin' at the front!"],
      game: ["Ya made this whole game? Dead clever, you. Is right!"],
      food: ["I'm starvin', me. Fancy some scran from Coco's?"],
      sweets: ["Sweet shop Friday? Get us a bag of them fizzy ones, will ya?"],
      christmas: ["I love Chrimbo, me! The tree's goin' up dead early this year."],
      fashion: ["Ooh, that's a boss outfit, that. Where'd ya get it, Primarny?"],
      jewellery: ["Dead sparkly, that. I love a bit of bling, me."],
      squishies: ["Them squishies are dead cute. Yer room's chocka with them, mind."],
      car: ["That pink car is boss! Give us a lift to the shops, love?"],
      house: ["Yer house is lovely, love. Yer room's a tip, mind. Yer dad said."],
      sport: ["Yer dad's on about the boxin' again. I'd rather watch the footy, me."],
      creepy: ["I'm not goin' in that creepy house, no chance! Gives me the heebie-jeebies."],
      fallback: ["{w}? Ah, is right, love. Boss.", "Go 'ed, tell us more, love."],
      fallbackPlain: ["Ah, is right, love.", "Go 'ed, tell us more.", "Ooh, are ya now? Sound."],
      chatter: [
        "I'm just havin' a mooch round the shops.",
        "Yer dad's lookin' for a pub again. There isn't one, la!",
        "I'm doin' a roast on Sunday. You're comin', aren't ya?",
        "That Stella's dead posh, isn't she? Nice girl underneath, mind.",
        "Coco does a boss hot chocolate. I've had two already."
      ],
      asks: [
        { q: "Are ya comin' to ours at the weekend, love?", yes: "Boss! I'll get the good biscuits in.", no: "Ah, 'ey! Next week then, queen.", any: ["Sound, love. The door's always open."] },
        { q: "Have ya had yer tea yet?", yes: "Good girl. What did ya have?", no: "Ah, you must be starvin'! Get some scran down ya.", any: ["Well, there's always toast at ours, love."] },
        { q: "D'ya like me new jacket?", yes: "Ta, love! Dead cheap an' all.", no: "'Ey! Cheeky. It's boss, this.", any: ["I'll take that as a yes, queen."] }
      ],
      chips: ["What are you up to, Holly?", "Say something Scouse!"]
    };
    // What Holly and the neighbours say to each other when they are walking with Margot together
    Object.assign(BANTER, {
      "holly+stella": [[["holly", "Stella, love, that tiara is dead sparkly. Where's it from?"], ["stella", "It's royal. You wouldn't know the shop."]]],
      "holly+olivia": [[["olivia", "Holly, can you teach me to talk Scouse?"], ["holly", "Go 'ed then, queen. Say 'boss'. Is right!"]]],
      "holly+megan": [[["megan", "Holly, that pink jacket is a statement."], ["holly", "Ta, love! Dead cheap an' all."]]],
      "freya+holly": [[["freya", "Holly, race you to the corner!"], ["holly", "In these boots, love? Behave!"]]],
      "eve+holly": [[["holly", "Y'alright down there, Eve, love?"], ["eve", "Yes thank you. There's a ladybird on your sleeve."]]],
      "dotty+holly": [[["dotty", "Holly, your hair is the exact yellow I need for my sunflowers!"], ["holly", "Ah, 'ey, that's boss, that. Paint away, queen."]]],
      "holly+poppy": [[["poppy", "Holly, would you like some fairy cakes for Sunday?"], ["holly", "Ooh, yes please, love. I'm made up!"]]]
    });

    // ==================================================================
    // Wilfred: Margot's little brother. Runs rings round everyone, full of
    // space facts, things he's learned on YouTube Shorts, and dad jokes.
    // ==================================================================
    const wilfred = makeNPC("wilfred", "Wilfred", {
      male: true, skin: "#f2d2bf", top: 0x4caf50, trousers: 0x6b4423,
      hair: 0xd9752a, hairDeep: 0xb8601f, hairFront: 0xe8864a, hairFront2: 0xd9752a, hairMinY: 2.6, locks: false
    }, -5.5, 0.2, 2.0, 0, "#9fe6a0");
    (function () {
      wilfred.pace = 1.7;                        // runs rings round everyone
      wilfred.noFollow = "Can't stop, too many facts to share with the neighbourhood!";
      wilfred.homeYaw = 0;
      wilfred.exit = [];
      // Out from 8am to 9pm pestering the whole town, then home - though "home" for
      // Wilfred just means the landing outside everyone else's rooms, naturally.
      wilfred.routine = {
        wander: { lane: LANE_S, approach: [], yaw: 0, stroll: true, ring: true, spots: TOWN_LOOP.slice(6).concat(TOWN_LOOP.slice(0, 6)), from: 8, to: 21, rest: "home" },
        home: { lane: LANE_N, approach: [[0, 8.4]], yaw: 0, spots: [[-3.5, -12]] }
      };
      VOICE_STYLE.wilfred = { male: true, pitch: 1.18, rate: 1.18, like: /ryan|daniel|arthur|george|uk english male/i };
      VOICE_ORDER.push("wilfred");
      loadVoices();
    })();
    PERSONAS.wilfred = {
      own: true,
      noSquishie: "Haven't got one, sorry! I've got a fact though, if you want it instead.",
      words: [
        [/space|planet|moon|star|universe|galaxy/i, [
          "Space fact! Jupiter is so big you could fit over a thousand Earths inside it.",
          "Did you know there's a planet that might rain actual diamonds? It's called 55 Cancri e!",
          "Saturn is so light it would actually float, if you had a bath big enough."
        ]],
        [/youtube|shorts|video/i, [
          "I saw this video of a dog called Bobbie who got lost and walked nearly three thousand miles to find his way home. THREE THOUSAND MILES!",
          "There's a Short of an octopus changing colour AND shape in under a second. My brain can't even do that fast."
        ]],
        [/joke|funny/i, ["Why don't scientists trust atoms? Because they make up everything!", "What do you call a fish with no eyes? A fsh!"]]
      ],
      greet: ["Margot! Did you know octopuses have three hearts?", "Hiya! Guess what I learned today...", "Oh good, you're here, I've been SAVING this fact for you."],
      howareyou: ["I'm great! Did you know your skeleton basically renews itself every ten years? Mad.", "Can't complain! Well, I could, but I'd rather tell you a fact."],
      name: ["I'm Wilfred! Keeper of facts, teller of jokes, official annoyer of sisters."],
      thanks: ["No worries! Bonus fact: bananas are berries, but strawberries aren't."],
      sorry: ["It's fine! Did you know 'sorry' is 'gomen' in Japanese? See, now you know something too."],
      bye: ["Bye! Don't forget: a group of flamingos is called a flamboyance.", "See ya! I'll have a new fact ready for next time."],
      joke: [
        "Why don't scientists trust atoms? Because they make up everything!",
        "What do you call a fish with no eyes? A fsh!",
        "Why did the scarecrow win an award? Because he was outstanding in his field!",
        "What do you call cheese that isn't yours? Nacho cheese!",
        "Why can't you give Elsa a balloon? Because she'll let it go!",
        "What's brown and sticky? A stick!"
      ],
      age: ["Old enough to know a LOT of facts, young enough to still annoy Mabel."],
      yes: ["Yes! Correct! Like how yes, Pluto should still count as a planet. Fight me."],
      no: ["No? Okay. Did you know 'no' is one of the first words babies learn?"],
      why: ["Why? That's basically my whole personality. Why is the sky blue, though? Light scattering. Cool, right?"],
      question: ["Ooh, a question! Love those. Here's a fact instead: honey never goes off. Ever."],
      likeq: ["{w}? I like most things, but mostly space, YouTube Shorts, and dad jokes."],
      compliment: ["Aw, thanks! Compliments probably release the same brain chemical as chocolate. Probably. I read it somewhere."],
      insult: ["Rude! Though being rude uses more face muscles than smiling, so really you're the one working hard here."],
      night: ["Night! Did you know you forget most of your dreams within ten minutes of waking up?"],
      day: ["Lovely day for learning facts, this."],
      wilfred: ["That's me! Fact machine, joke machine, occasional annoyance."],
      dad: ["Dad's great. Did you know we share fifty percent of our DNA? Mad, that."],
      mabel: ["Mabel pretends she doesn't like my facts. She definitely does."],
      holly: ["Holly keeps telling me to turn my music down. I turn it UP instead. That's a joke. Mostly."],
      margot: ["Margot's my sister! She pretends to ignore my facts but I know she loves them really."],
      dog: ["Winnie is sound. Did you know dogs can smell about ten thousand times better than us?"],
      school: ["School's fine. I learn my best facts from YouTube Shorts, if I'm honest."],
      homework: ["Homework's just facts you're forced to learn. I prefer the ones I pick myself."],
      game: ["You made this whole game? Dead clever. Fact to celebrate: the first video game was made in 1958!"],
      food: ["Food's great. Honey's the only food that never spoils, you know."],
      music: ["I've got great taste in music, actually. Holly disagrees. Holly is wrong."],
      fallback: ["{w}? Interesting! Speaking of which, did you know octopuses have blue blood?"],
      fallbackPlain: ["Ooh, okay! Speaking of nothing in particular, lightning is hotter than the surface of the sun."],
      smart: [
        "Did you know Jupiter is so big you could fit over a thousand Earths inside it?",
        "Fun fact: a day on Venus is longer than a whole year on Venus!",
        "I saw this video of a dog called Bobbie who got lost and walked nearly three thousand miles to find his way home. THREE THOUSAND MILES.",
        "There's a planet that might rain actual diamonds. It's called 55 Cancri e. I'm calling it Diamond Planet.",
        "Saturn is so light it would float in a bath, if you had one big enough.",
        "Why don't scientists trust atoms? Because they make up everything!",
        "The sun is so big that a million Earths could fit inside it. A MILLION.",
        "There's a Short I saw where an octopus changes colour AND shape in under a second. Unreal.",
        "Why did the scarecrow win an award? Because he was outstanding in his field!",
        "A bolt of lightning is hotter than the surface of the sun. Properly mad, that."
      ],
      chatter: [
        "Did you know a shrimp's heart is in its head?",
        "I learned three new facts today. Want to hear all of them?",
        "I'm working on a new joke. It's not ready yet, but it's going to be amazing.",
        "I've been practising my dad jokes on Dad. He says they're terrible. I think that means they're working."
      ],
      chips: ["Tell me a fact!", "Tell me a joke!"]
    };
    // Wilfred can't be asked to come along like the neighbours (he's always off on his
    // own circuit of the neighbourhood), so instead he pipes up with a random fact or joke
    // wherever he happens to be - he doesn't need an audience.
    // Wilfred used to pipe up on his own, unprompted, every 20-40 seconds from
    // anywhere on the map - that got relentless, so his facts and jokes now only
    // come out when Margot actually walks up and talks to him (press E), the
    // same as every other neighbour.
    function updateWilfred() {}

    // ==================================================================
    // The Neighbourhood Prison and the 20mph speed trap. Fat Daddy is the bobby on duty.
    // ==================================================================
    const JAIL_X = 430;
    const station = makeBuilding(JAIL_X, false, {
      W: 12, D: 12, name: "Police Station", wall: M(0xdfe8f5), trim: M(0x1f3c88, 0.6), floor: ["#cfd8e6", "#eef2f8"],
      awning: ["#1f3c88", "#ffffff"], sign: "POLICE", signW: 6, signSize: 80, signBg: "#1f3c88", signFg: "#ffffff"
    });
    // ---- Extra streetlamps scattered along all three streets ----
    // Reuses the existing lampMetalMat/lampBulbMat, so every new fixture
    // inherits the day/night warm-glow behaviour for free, with no new
    // wiring. Runs after every makeBuilding() call (station is the last),
    // so buildings[] is complete and any spot landing inside a building's
    // footprint is simply skipped.
    (function () {
      function addStreetLamp(x, z, axis, dir) {
        for (const b of buildings) {
          if (x > b.minX - 1 && x < b.maxX + 1 && z > b.minZ - 1 && z < b.maxZ + 1) return;
        }
        addBox(0.5, 0.3, 0.5, x, 0.28, z, lampMetalMat, { solid: true });
        addBox(0.2, 6.4, 0.2, x, 3.4, z, lampMetalMat, { solid: true });
        const ox = axis === "x" ? dir * 1.0 : 0, oz = axis === "z" ? dir * 1.0 : 0;
        const armW = axis === "x" ? 1.8 : 0.18, armD = axis === "x" ? 0.18 : 1.8;
        addBox(armW, 0.18, armD, x + ox, 6.5, z + oz, lampMetalMat, { castShadow: false });
        const bw = axis === "x" ? 0.8 : 0.5, bd = axis === "x" ? 0.5 : 0.8;
        addBox(bw, 0.2, bd, x + (axis === "x" ? dir * 1.85 : 0), 6.3, z + (axis === "z" ? dir * 1.85 : 0), lampBulbMat, { castShadow: false });
      }
      // Main road (z=19): house-side pavement at z=12.9 (arm leans toward
      // the road, +z), opposite pavement at z=25.1 (arm leans -z).
      [-70, -35, 50, 130, 180, 230, 280, 330].forEach((x) => {
        addStreetLamp(x, 12.9, "z", 1);
        addStreetLamp(x, 25.1, "z", -1);
      });
      // Bramble Row (z=82): north pavement at z=75.9 (arm leans +z toward
      // the road), south pavement at z=88.1 (arm leans -z).
      [-80, -20, 40, 100, 140].forEach((x) => {
        addStreetLamp(x, 75.9, "z", 1);
        addStreetLamp(x, 88.1, "z", -1);
      });
      // Acorn Walk (x=85), a north-south street: arm bends along x instead.
      [35, 65].forEach((z) => {
        addStreetLamp(79.9, z, "x", 1);
        addStreetLamp(90.1, z, "x", -1);
      });
    })();

    const JAIL = {
      fine: 30, bail: 25,
      cell: { minX: JAIL_X + 2.5, maxX: JAIL_X + 5.7, minZ: station.zf(11.7), maxZ: station.zf(0.5) },
      inside: { x: JAIL_X + 4.0, z: station.zf(6) },                  // where Margot lands
      prisoner: [JAIL_X + 4.4, station.zf(3.2)],                      // where a locked up neighbour waits
      bunk: { x: JAIL_X + 3.5, z: station.zf(10.3) },
      door: { x: JAIL_X + 3.0, z: station.zf(6) },
      desk: { x: JAIL_X - 3, z: station.zf(6.4) },
      window: { x: JAIL_X + 4.1, z: 8.0 },                            // outside, by the barred window
      // Two separate speed zones, scattered to different, less predictable
      // spots along the main road rather than both sitting by the shops.
      zones: [
        { limit: 40, camX: -60, zoneA: -72, zoneB: -48, signZ: 13.7, camZ: 24.3 },
        { limit: 50, camX: 380, zoneA: 368, zoneB: 392, signZ: 13.7, camZ: 24.3 }
      ]
    };
    const jailDoorCollider = { minX: JAIL_X + 2.05, maxX: JAIL_X + 2.35, minY: 0, maxY: 4.5, minZ: station.zf(7), maxZ: station.zf(5), active: false };
    let catchBoard = null;         // the "Catch of the Day" chalkboard
    let camLamps = [];
    let camDotsArr = [];
    const jailSquirrel = new THREE.Group();
    (function () {
      const X = JAIL_X, zf = station.zf;
      const steel = M(0x8d96a3, 0.35);
      const navy = M(0x1f3c88, 0.6);
      // Cell bars from front wall to back wall, with a barred door in the middle
      const barGeo = new THREE.CylinderGeometry(0.05, 0.05, 4.2, 6);
      for (let lz = 0.4; lz < 11.9; lz += 0.42) {
        const bar = new THREE.Mesh(barGeo, lz > 5 && lz < 7 ? navy : steel);
        bar.position.set(X + 2.2, 2.3, zf(lz));
        scene.add(bar);
      }
      [0.35, 2.3, 4.35].forEach((y) => addBox(0.12, 0.1, 11.6, X + 2.2, y, zf(6.1), steel, { castShadow: false }));
      addBox(0.3, 0.4, 0.3, X + 2.2, 2.2, zf(5.2), M(0xf7d060, 0.3), { castShadow: false });      // the lock
      colliders.push({ minX: X + 2.05, maxX: X + 2.35, minY: 0, maxY: 4.5, minZ: zf(5), maxZ: zf(0.2), active: true });
      colliders.push({ minX: X + 2.05, maxX: X + 2.35, minY: 0, maxY: 4.5, minZ: zf(12), maxZ: zf(7), active: true });
      colliders.push(jailDoorCollider);
      // Barred window in the front wall (seen from the street and from inside)
      [6.27, 5.73].forEach((z) => {
        addBox(2.0, 1.6, 0.08, X + 4.1, 2.7, z, M(0x2a3140, 0.8), { castShadow: false });
        for (let i = -2; i <= 2; i++) addBox(0.07, 1.6, 0.12, X + 4.1 + i * 0.4, 2.7, z, steel, { castShadow: false });
      });
      // Bunk bed with a striped blanket
      const bx = X + 4.95, bz = zf(10.3);
      const stripes = makeTileTexture("#7a8496", "#e8ecf2");
      stripes.repeat.set(1, 6);
      const blanket = new THREE.MeshStandardMaterial({ map: stripes, roughness: 0.9 });
      [0.55, 2.15].forEach((y) => {
        addBox(1.5, 0.22, 3.0, bx, y, bz, steel);
        addBox(1.4, 0.16, 2.2, bx, y + 0.19, bz - 0.3, blanket, { castShadow: false });
        addBox(1.1, 0.18, 0.6, bx, y + 0.2, bz + 1.1, trimWhite, { castShadow: false });
      });
      [[-0.7, -1.45], [0.7, -1.45], [-0.7, 1.45], [0.7, 1.45]].forEach(([ox, oz]) => addBox(0.1, 2.5, 0.1, bx + ox, 1.25, bz + oz, steel, { castShadow: false }));
      colliders.push({ minX: bx - 0.8, maxX: bx + 0.8, minY: 0.2, maxY: 2.6, minZ: bz - 1.55, maxZ: bz + 1.55, active: true });
      // A bench, a stool with a tin mug, and a tally chart scratched on the wall
      addBox(0.7, 0.5, 2.4, X + 5.5, 0.45, zf(3.0), M(0x8a5a3c, 0.8), { solid: true });
      addBox(0.5, 0.6, 0.5, X + 5.45, 0.5, zf(6.6), M(0x8a5a3c, 0.8), { solid: true });
      const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.1, 0.2, 12), steel);
      mug.position.set(X + 5.45, 0.9, zf(6.6));
      scene.add(mug);
      const handle = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.018, 6, 10), steel);
      handle.position.set(X + 5.33, 0.9, zf(6.6));
      scene.add(handle);
      const tc = document.createElement("canvas");
      tc.width = 256;
      tc.height = 160;
      const tx = tc.getContext("2d");
      tx.fillStyle = "#dfe8f5";
      tx.fillRect(0, 0, 256, 160);
      tx.strokeStyle = "#5b6475";
      tx.lineWidth = 4;
      tx.lineCap = "round";
      for (let g = 0; g < 7; g++) {
        const gx = 22 + (g % 4) * 58, gy = 22 + Math.floor(g / 4) * 70;
        const marks = g === 6 ? 3 : 4;
        for (let i = 0; i < marks; i++) {
          tx.beginPath();
          tx.moveTo(gx + i * 10, gy);
          tx.lineTo(gx + i * 10 + 2, gy + 46);
          tx.stroke();
        }
        if (g < 6) {
          tx.beginPath();
          tx.moveTo(gx - 8, gy + 38);
          tx.lineTo(gx + 40, gy + 8);
          tx.stroke();
        }
      }
      const tally = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 1.2), new THREE.MeshStandardMaterial({ map: new THREE.CanvasTexture(tc), roughness: 0.9 }));
      tally.position.set(X + 5.78, 2.7, zf(7.6));
      tally.rotation.y = -Math.PI / 2;
      scene.add(tally);
      // The front desk, where bail is paid
      addBox(2.8, 1.1, 1.0, X - 3, 0.75, zf(8), navy, { solid: true });
      addBox(3.0, 0.1, 1.2, X - 3, 1.35, zf(8), trimWhite, { castShadow: false });
      makeSignBoard(["BAIL DESK"], 2.2, 0.45, "#ffffff", "#1f3c88", 70, X - 3, 0.85, zf(7.46), false);
      // A blue lamp over the door
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.3, 12, 10), new THREE.MeshStandardMaterial({ color: 0x3f7fff, emissive: 0x2a5cff, emissiveIntensity: 0.9 }));
      lamp.position.set(X, 5.0, 6.6);
      scene.add(lamp);
      // "Catch of the Day" chalkboard on an easel outside
      const cc = document.createElement("canvas");
      cc.width = 512;
      cc.height = 340;
      const tex = new THREE.CanvasTexture(cc);
      const board = new THREE.Mesh(new THREE.BoxGeometry(2.8, 1.86, 0.08), [0, 1, 2, 3, 4, 5].map((i) => (i === 4 ? new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 }) : cafeTrim)));
      board.position.set(X - 4.1, 1.7, 8.5);
      board.rotation.x = -0.12;
      scene.add(board);
      [-1.1, 1.1].forEach((ox) => addBox(0.1, 1.5, 0.1, X - 4.1 + ox, 0.75, 8.42, cafeTrim, { castShadow: false }));
      colliders.push({ minX: X - 5.5, maxX: X - 2.7, minY: 0, maxY: 2.8, minZ: 8.3, maxZ: 8.7, active: true });
      catchBoard = { canvas: cc, tex, text: null };

      // ---- Two speed zones along the road, each with one red-and-white sign and its own yellow speed camera ----
      const discGeo = new THREE.CircleGeometry(0.75, 28);
      JAIL.zones.forEach((zone) => {
        const sc = document.createElement("canvas");
        sc.width = sc.height = 128;
        const sx = sc.getContext("2d");
        sx.fillStyle = "#ffffff";
        sx.beginPath();
        sx.arc(64, 64, 62, 0, Math.PI * 2);
        sx.fill();
        sx.strokeStyle = "#e0202f";
        sx.lineWidth = 15;
        sx.beginPath();
        sx.arc(64, 64, 53, 0, Math.PI * 2);
        sx.stroke();
        sx.fillStyle = "#16181d";
        sx.font = "bold 58px Arial, sans-serif";
        sx.textAlign = "center";
        sx.textBaseline = "middle";
        sx.fillText(String(zone.limit), 64, 68);
        const signMat = new THREE.MeshStandardMaterial({ map: new THREE.CanvasTexture(sc), roughness: 0.6 });
        const signX = zone.camX, signZ = zone.signZ;
        addBox(0.14, 3.4, 0.14, signX, 1.7, signZ, lampMetalMat, { solid: true });
        [-1, 1].forEach((s) => {
          const disc = new THREE.Mesh(discGeo, signMat);
          disc.position.set(signX + s * 0.09, 3.3, signZ);
          disc.rotation.y = s * Math.PI / 2;
          scene.add(disc);
        });
        addBox(0.06, 1.5, 0.06, signX, 3.3, signZ, trimWhite, { castShadow: false });

        const cz = zone.camZ;
        addBox(0.2, 3.6, 0.2, zone.camX, 1.8, cz, lampMetalMat, { solid: true });
        addBox(1.0, 1.3, 0.7, zone.camX, 4.1, cz, M(0xffd21f, 0.5));
        addBox(0.5, 0.5, 0.1, zone.camX, 4.2, cz - 0.38, M(0x16181d, 0.3), { castShadow: false });
        const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0 }));
        lamp.position.set(zone.camX + 0.3, 4.5, cz - 0.38);
        scene.add(lamp);
        camLamps.push(lamp);
        // Dotty's handiwork, only there on the days she gets caught
        const dots = new THREE.Group();
        [[-0.3, 4.4], [0.25, 3.8], [0.05, 4.55], [-0.2, 3.75], [0.35, 4.3]].forEach(([ox, y]) => {
          const dot = new THREE.Mesh(sqBall, M(0xfff06a, 0.5));
          dot.scale.set(0.24, 0.24, 0.06);
          dot.position.set(zone.camX + ox, y, cz + 0.36);
          dots.add(dot);
        });
        dots.visible = false;
        scene.add(dots);
        camDotsArr.push(dots);
      });
      // Nutty the squirrel, who comes with Eve when she visits
      const fur = M(0xa9683a, 0.9);
      [[0, 0.22, 0, 0.2, 0.24, 0.26], [0, 0.48, 0.14, 0.15, 0.15, 0.15], [0, 0.42, -0.26, 0.12, 0.3, 0.14]].forEach(([x, y, z, sx2, sy, sz]) => {
        const m = new THREE.Mesh(sqBall, fur);
        m.scale.set(sx2 * 2, sy * 2, sz * 2);
        m.position.set(x, y, z);
        jailSquirrel.add(m);
      });
      jailSquirrel.position.set(JAIL.window.x - 2.0, 0, 7.4);
      jailSquirrel.rotation.y = Math.PI;
      jailSquirrel.visible = false;
      scene.add(jailSquirrel);
    })();

    // Who can end up in the cell, and what for
    const PRISONERS = {
      stella: { title: "Aggravated squishie squeezing", lines: [
        "This is a royal misunderstanding! I squeezed ONE jumbo unicorn. With both hands. Gently. Ish.",
        "I demand a velvet cushion for this bench. And a lawyer. A royal one.",
        "Dyer reported me. DYER. After everything I've done for his shop. Which is nothing, but still."],
        bail: "You... paid for me? Hmph. I shall remember this, Margot. Possibly fondly.", snack: "Prison food at last. I mean, thank you. It's acceptable." },
      freya: { title: "Speeding on foot: 22mph in a 20 zone", lines: [
        "I set off the speed camera in my trainers! Twenty two miles an hour, Margot. On FOOT.",
        "Honestly? Worth it. It's official now. I'm faster than the speed limit.",
        "I've done four hundred star jumps in here already. Best cell workout ever."],
        bail: "Yes! Freedom! Race you out of here. Slowly. Under twenty.", snack: "Carbs! Perfect for my cell circuit training." },
      dotty: { title: "Painting polka dots on the speed camera", lines: [
        "They caught me red handed. Well, yellow handed. The camera looked so plain!",
        "I only did forty dots on the camera. And a few on the pavement. And one on Fat Daddy's shoe.",
        "This cell is so grey. Do you think they'd mind a few spots on the wall?"],
        bail: "Thank you, Margot! I'll paint you a thank you card. With dots.", snack: "Ooh, a round one! It's basically an edible dot." },
      olivia: { title: "Hiding homework from the Spelling Police", lines: [
        "The Spelling Police got me! I only hid my homework under a bush in the park. Once. This week.",
        "They asked me to spell 'guilty'. I got it wrong. That made it worse.",
        "Do you think they do spellings in prison? Please say no."],
        bail: "You're the best mate in the whole world! Anti homework club forever!", snack: "A snack! You're a lifesaver. Prison is really boring without squishies." },
      poppy: { title: "Unauthorised gardening", lines: [
        "Unauthorised gardening, they called it! All I did was plant a few giant sunflowers in the middle of the footpath.",
        "I'm telling you, Nutty the squirrel framed me. He was holding the trowel when I turned round.",
        "I do hope somebody is watering my tulips while I'm in here."],
        bail: "Oh, bless you, Margot! Fairy cakes for a week, I promise.", snack: "How kind! It's not a fairy cake, but it's lovely." },
      megan: { title: "Blocking the pavement with a catwalk", lines: [
        "They arrested me for fashion, Margot. FASHION. It was one rope barrier and a tiny catwalk outside Primarny.",
        "Nobody could get past, apparently. They could have just walked the catwalk like everybody else!",
        "These stripes are doing nothing for me. Cell chic is not a thing."],
        bail: "Darling! You've saved me from stripes. I owe you a whole makeover.", snack: "A snack in prison? How very glamorous. Thank you, darling." },
      coco: { title: "Rapping too loudly at 7am", lines: [
        "♪ Locked up at dawn for a mocha song, the princess next door said it's far too strong! ♪ Stella complained, lovely.",
        "A noise complaint! For one little rap while I frothed the milk at seven in the morning.",
        "Who's minding the café, lovely? The cookies will be going cold."],
        bail: "♪ Out of the cell, ring the bell, Margot's the one who treats me well! ♪ Thank you, lovely!", snack: "One of my own cookies! Well, that's cheered me right up, lovely." }
    };
    // Rude words that earn a day in the cell, typed or spoken (speech recognition often writes them as f***)
    const SWEAR_RE = /\b(f+u+c+k+\w*|s+h+i+t+\w*|bollocks|bastards?|bitch\w*|wank\w*|twats?|piss\w*|arse(d|s|hole|holes)?|ass(hole|holes)?|crap\w*|bugger\w*|bloody|damn\w*|dick(head|heads|s)?|prick|pricks|slag|slags|sod off)\b|\b[a-z]\*{2,}\w*|\*{3,}/i;

    // Routines: a cell for whoever is caught, the desk for Fat Daddy, and the window for Eve when she visits
    Object.keys(PRISONERS).forEach((id) => {
      const n = npcs.find((q) => q.id === id);
      n.routine.cell = { lane: LANE_N, yaw: -Math.PI / 2, spots: [JAIL.prisoner],
        approach: [[JAIL_X, 9.4], [JAIL_X, station.zf(2.2)], [JAIL_X + 1.3, station.zf(6)], [JAIL_X + 3.3, station.zf(6)]] };
    });
    fatDaddy.routine.station = { lane: LANE_N, approach: [[JAIL_X, 9.4], [JAIL_X, station.zf(2.2)]], yaw: 0, spots: [[JAIL_X - 3, station.zf(9.7)]] };
    eve.routine.visit = { lane: LANE_N, approach: [], yaw: Math.PI, spots: [[JAIL.window.x - 1.2, 8.1]] };
    // Fat Daddy's police helmet, worn when he is on duty
    const bobbyHat = new THREE.Group();
    (function () {
      const navy = M(0x1c2a52, 0.5);
      const dome = new THREE.Mesh(sqBall, navy);
      dome.scale.set(1.16, 1.0, 1.16);
      dome.position.y = 3.33;
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.66, 0.7, 0.08, 20), navy);
      brim.position.y = 3.12;
      const badge = new THREE.Mesh(sqBall, new THREE.MeshStandardMaterial({ color: 0xdfe3ea, metalness: 0.8, roughness: 0.25 }));
      badge.scale.set(0.2, 0.24, 0.08);
      badge.position.set(0, 3.36, 0.56);
      const top = new THREE.Mesh(sqBall, navy);
      top.scale.setScalar(0.18);
      top.position.y = 3.86;
      bobbyHat.add(dome, brim, badge, top);
      bobbyHat.visible = false;
      fatDaddy.doll.head.add(bobbyHat);
    })();

    social.jailDay = 0;            // the day Margot was locked up (she is in the cell while this is today)
    social.jailWhy = "";
    social.prisoner = null;        // { id, day } the neighbour in the cell today, if any
    social.jailRoll = 0;           // the last day the morning roll was made
    social.speedStrikes = 0;       // 0-4 warning strikes for speeding; the 5th sends her to the cell
    social.snackDay = {};
    let jailFx = null;             // the moment of being caught: flashes, whistle, then off to the cell
    let jailCookieAt = -1;
    let jailLastCarX = 0;
    let zoneWarnAt = -999;
    let jailWas = false;
    function margotJailed() {
      return social.jailDay === dayCount && dayCount > 0;
    }
    function jailPrisoner() {
      const p = social.prisoner;
      return p && p.day === dayCount ? npcs.find((n) => n.id === p.id) || null : null;
    }
    function jailBusy() {
      return margotJailed() || !!jailPrisoner();
    }
    function jailVisitTime() {
      // Eve keeps the prisoner company on some days, after school or at the weekend
      if (!jailPrisoner() || dayCount % 2 !== 0) return false;
      return isSchoolDay() ? dayHour >= 15.5 && dayHour < 19 : dayHour >= 10 && dayHour < 18;
    }
    function isSwearing(text) {
      return SWEAR_RE.test(text);
    }
    function drawCatchBoard() {
      const p = jailPrisoner();
      const rows = [];
      if (p) rows.push([p.name, PRISONERS[p.id].title]);
      if (margotJailed()) rows.push(["Margot", social.jailWhy === "swear" ? "Using rude words" : "Speeding in a pink convertible"]);
      const text = JSON.stringify(rows);
      if (text === catchBoard.text) return;
      catchBoard.text = text;
      const ctx = catchBoard.canvas.getContext("2d");
      ctx.fillStyle = "#2f3b36";
      ctx.fillRect(0, 0, 512, 340);
      ctx.textAlign = "center";
      ctx.fillStyle = "#ffe9a8";
      ctx.font = "bold 46px Segoe UI, Arial, sans-serif";
      ctx.fillText("Catch of the Day", 256, 62);
      ctx.fillStyle = "#ffffff";
      if (!rows.length) {
        ctx.font = "bold 40px Segoe UI, Arial, sans-serif";
        ctx.fillText("Nobody!", 256, 170);
        ctx.font = "28px Segoe UI, Arial, sans-serif";
        ctx.fillText("Well done, everyone.", 256, 220);
      }
      rows.forEach(([name, why], i) => {
        const y = 130 + i * 110;
        ctx.font = "bold 44px Segoe UI, Arial, sans-serif";
        ctx.fillStyle = "#ffffff";
        ctx.fillText(name, 256, y);
        ctx.font = "25px Segoe UI, Arial, sans-serif";
        ctx.fillStyle = "#cfe8d8";
        ctx.fillText(why, 256, y + 40);
      });
      catchBoard.tex.needsUpdate = true;
    }
    function jailWhistle() {
      for (let i = 0; i < 3; i++) {
        tone("square", 2350, 2500, 0.16, 0.1, i * 0.2);
        tone("sine", 2500, 2350, 0.16, 0.1, i * 0.2 + 0.08);
      }
    }
    function takeHotbarItem(id) {
      for (let i = 0; i < inventory.length; i++) {
        const it = inventory[i];
        if (it && it.id === id) {
          it.count--;
          if (it.count <= 0) inventory[i] = null;
          renderHotbar();
          return true;
        }
      }
      return false;
    }
    function hasHotbarItem(id) {
      return inventory.some((it) => it && it.id === id && it.count > 0);
    }
    // Caught! A moment for the flashes and the whistle, then off to the cell.
    function jailCatch(why, mph, limit) {
      if (jailFx || margotJailed() || gig || dance || sleeping) return;
      jailFx = { why, mph: mph || 0, limit: limit || 20, t: 0, flashes: 0 };
      jailWhistle();
      if (why === "speed") toast("PEEP! Speed camera: " + mph + " mph in a " + (limit || 20) + " zone", 3200);
      else toast("PEEP! Rude words are against the law on this street", 3200);
    }
    // A speeding strike that isn't the 5th yet: a telling-off, but she stays free.
    function speedWarning(mph, limit, strikes) {
      const left = 5 - strikes;
      const line = "Oi! " + mph + " in a " + (limit || 20) + " zone! That's strike " + strikes + " of 5 — "
        + left + " more and it's the cell for you!";
      npcSay(fatDaddy, line, 6);
      logChat("Fat Daddy", line);
      toast("Speeding strike " + strikes + "/5! " + left + " more and you're nicked.", 4200);
      saveGame(true);
    }
    function jailLockUp(why, mph, limit) {
      if (scooting) stopScooter();
      if (driving) exitCar();
      if (quiz) closeQuiz();
      closeTrade();
      closeCabinet();
      closeShop();
      if (talkingTo) endConvo();
      if (sitting) standUp();
      setFollowAll(false);
      social.jailDay = dayCount;
      social.jailWhy = why;
      social.arrests = (social.arrests || 0) + 1;
      player.position.set(JAIL.inside.x, 0.2, JAIL.inside.z);
      player.rotation.y = -Math.PI / 2;
      velocity.set(0, 0, 0);
      jailCookieAt = dogTime + 28;
      // The bobby is at his desk straight away
      fatDaddy.goal = "station";
      routinePlace(fatDaddy, "station", fatDaddy.routine.station.spots[0]);
      const line = why === "speed"
        ? "Slow down, love! " + mph + " in a " + (limit || 20) + " zone. That's a day in the cell for you."
        : "Oi! Language, Margot! We don't use words like that round here. That's a day in the cell.";
      npcSay(fatDaddy, line, 7);
      logChat("Fat Daddy", line);
      toast("You're in the cell until morning. Sleep in the bunk, or pay the " + JAIL.fine + " Girlblox fine at the cell door", 6000);
      saveGame(true);
    }
    function jailRelease(message) {
      social.jailDay = 0;
      jailDoorCollider.active = false;
      jailCookieAt = -1;
      player.position.set(JAIL_X, 0, 9.8);
      player.rotation.y = 0;
      velocity.set(0, 0, 0);
      if (message) toast(message, 4500);
      dogHappy = 2.2;
      saveGame(true);
    }
    function jailPayFine() {
      if (!margotJailed()) return "You're not in any trouble, love.";
      if (coins < JAIL.fine) {
        toast("You need " + JAIL.fine + " Girlblox to pay the fine", 3000);
        return "You haven't got " + JAIL.fine + " Girlblox, love. It's the bunk for you tonight.";
      }
      coins -= JAIL.fine;
      renderHotbar();
      const line = "Fine paid. Off you go, love. And remember: twenty's plenty!";
      npcSay(fatDaddy, line, 5);
      jailRelease("Fine paid: " + JAIL.fine + " Girlblox. You're free to go");
      return line;
    }
    function jailSleep() {
      if (sleeping || !margotJailed()) return;
      sleeping = true;
      margotSay("Night night. Twenty's plenty from now on.", 2);
      fadeEl.style.opacity = "1";
      setTimeout(() => {
        advanceTime(((7 - dayHour) + 24) % 24 || 24);
        sendEveryoneHome();
        jailRelease("");
        fadeEl.style.opacity = "0";
        setTimeout(() => {
          sleeping = false;
          toast("You've served your day. Off you go!", 4000);
          margotSay("Morning! I've served my time. I'll be good, promise.", 5);
        }, 700);
      }, 1300);
    }
    function jailBail() {
      const p = jailPrisoner();
      if (!p) return null;
      if (margotJailed()) return "You can't bail anyone out from in there, love!";
      if (coins < JAIL.bail) {
        toast("Bail is " + JAIL.bail + " Girlblox", 3000);
        return "Bail's " + JAIL.bail + " Girlblox, love. Come back when you've got it.";
      }
      coins -= JAIL.bail;
      renderHotbar();
      social.prisoner = null;
      p.jailed = false;
      social.friends[p.id] = (social.friends[p.id] || 0) + 2;
      spawnHeart(p.group.position.x, p.group.position.y + 4.4 * (p.size || 1), p.group.position.z);
      const thanks = PRISONERS[p.id].bail;
      npcSay(p, thanks, 6);
      logChat(p.name, thanks);
      toast("You bailed out " + p.name + "! Big friendship boost", 4000);
      tone("triangle", 660, 990, 0.2, 0.12);
      tone("triangle", 990, 1320, 0.25, 0.12, 0.18);
      saveGame(true);
      return thanks;
    }
    function jailSnack(npc, id) {
      if (!takeHotbarItem(id)) return "I'd love one, but your pockets are empty!";
      if (social.snackDay[npc.id] !== dayCount) {
        social.snackDay[npc.id] = dayCount;
        social.friends[npc.id] = (social.friends[npc.id] || 0) + 1;
        spawnHeart(npc.group.position.x, npc.group.position.y + 4.4 * (npc.size || 1), npc.group.position.z);
      }
      return PRISONERS[npc.id].snack;
    }
    // Chat hooks: what the prisoner and the bobby say, and the quick replies on offer
    function jailOpening(npc) {
      if (npc === jailPrisoner()) return packLine(npc, "jail", PRISONERS[npc.id].lines);
      if (npc === fatDaddy && fatDaddy.goal === "station") {
        const p = jailPrisoner();
        if (margotJailed()) return "Sorry, love. Rules are rules. It's a sleep in the bunk, or a " + JAIL.fine + " Girlblox fine and you can go.";
        if (p) return "Evening all. I've got " + p.name + " in the cell. " + PRISONERS[p.id].title + ". Bail's " + JAIL.bail + " Girlblox, love.";
      }
      return null;
    }
    function jailChips(npc) {
      const p = jailPrisoner();
      if (npc === p) {
        const list = ["What happened?"];
        if (!margotJailed()) list.push("I'll bail you out! (" + JAIL.bail + ")");
        if (hasHotbarItem("cookie")) list.push("Have a cookie");
        if (hasHotbarItem("hotchoc")) list.push("Have a hot chocolate");
        return list;
      }
      if (npc === fatDaddy && fatDaddy.goal === "station") {
        if (margotJailed()) return ["Pay my fine (" + JAIL.fine + ")", "Sorry, Dad"];
        if (p) return ["Bail out " + p.name + " (" + JAIL.bail + ")"];
      }
      return [];
    }
    function jailChat(npc, text) {
      const p = jailPrisoner();
      if (npc === p) {
        if (/bail/.test(text)) return jailBail();
        if (/cookie/.test(text) && hasHotbarItem("cookie")) return jailSnack(npc, "cookie");
        if (/hot choc/.test(text) && hasHotbarItem("hotchoc")) return jailSnack(npc, "hotchoc");
        if (/what happened|why are you|how did you|what did you do|prison|jail|cell|arrest/.test(text)) return packLine(npc, "jail", PRISONERS[npc.id].lines);
      }
      if (npc === fatDaddy && fatDaddy.goal === "station") {
        if (margotJailed() && /fine|pay/.test(text)) return jailPayFine();
        if (margotJailed() && /sorry/.test(text)) return "I know you are, love. You still have to serve your day. Or pay the fine. Dad's rules AND the law.";
        if (p && /bail/.test(text)) return jailBail();
      }
      return null;
    }
    function considerJail(consider, d2, P) {
      if (P.x < JAIL_X - 9) return;
      if (margotJailed()) {
        consider({ type: "jailbunk" }, d2(JAIL.bunk.x, JAIL.bunk.z), 2.6);
        consider({ type: "jailfine" }, d2(JAIL.door.x, JAIL.door.z), 2.2);
        return;
      }
      const p = jailPrisoner();
      if (!p) return;
      if (P.z > 6.2) consider({ type: "talk", npc: p }, d2(JAIL.window.x, JAIL.window.z), 3.0);
      else consider({ type: "jailbail" }, d2(JAIL.desk.x, JAIL.desk.z), 2.8);
    }
    function jailPrompt(type, key) {
      if (type === "jailbunk") return "Press " + key + " to sleep in the bunk until morning and serve your time";
      if (type === "jailfine") return "Press " + key + " to pay the " + JAIL.fine + " Girlblox fine and walk out";
      const p = jailPrisoner();
      return p ? "Press " + key + " to bail out " + p.name + " for " + JAIL.bail + " Girlblox" : "";
    }
    function updateJail(dt) {
      // A new morning: yesterday's prisoner goes home, and about one day in three somebody new is caught
      if (social.jailRoll !== dayCount) {
        const firstEver = !social.jailRoll;
        social.jailRoll = dayCount;
        social.prisoner = null;
        if (!firstEver && Math.random() < 1 / 3) {
          const ids = Object.keys(PRISONERS).filter((id) => {
            const n = npcs.find((q) => q.id === id);
            return !n.following && !n.onStage;
          });
          if (ids.length) social.prisoner = { id: ids[Math.floor(Math.random() * ids.length)], day: dayCount };
        }
      }
      const p = jailPrisoner();
      for (let i = 0; i < npcs.length; i++) {
        const n = npcs[i];
        const inside = n === p;
        if (inside && !n.jailed) n.following = false;
        n.jailed = inside;
      }
      const onDuty = fatDaddy.goal === "station";
      if (bobbyHat.visible !== onDuty) bobbyHat.visible = onDuty;
      const dottyCaught = !!p && p.id === "dotty";
      camDotsArr.forEach((d) => { if (d.visible !== dottyCaught) d.visible = dottyCaught; });
      const nutty = eve.place === "visit" && eve.goal === "visit" && !eve.path;
      if (jailSquirrel.visible !== nutty) jailSquirrel.visible = nutty;
      drawCatchBoard();

      // The speed cameras - two separate zones, further up the road from each other
      if (driving) {
        const mph = Math.round(Math.abs(carSpeed) * 1.6);
        const x = car.position.x;
        // Both signs live on the High Street road bed only (z 8-30) - a car
        // crossing the same X on a different street (e.g. Bramble Row)
        // must not trip a camera it was never anywhere near.
        const onHighStreet = car.position.z > 8 && car.position.z < 30;
        JAIL.zones.forEach((zone) => {
          if (onHighStreet && x > zone.zoneA && x < zone.zoneB && mph > zone.limit && dogTime - zoneWarnAt > 45) {
            zoneWarnAt = dogTime;
            toast(zone.limit + " mph zone! Watch your speed", 2600);
          }
          if (onHighStreet && (jailLastCarX - zone.camX) * (x - zone.camX) < 0 && mph > zone.limit) jailCatch("speed", mph, zone.limit);
        });
        jailLastCarX = x;
      } else jailLastCarX = car.position.x;
      if (jailFx) {
        jailFx.t += dt;
        // The camera flashes twice
        if (jailFx.flashes === 0 || (jailFx.flashes === 1 && jailFx.t > 0.4)) {
          jailFx.flashes++;
          screenFlash();
        }
        const flashOn = jailFx.t % 0.4 < 0.15 ? 3 : 0;
        camLamps.forEach((lamp) => { lamp.material.emissiveIntensity = flashOn; });
        if (jailFx.t > 1.7) {
          const fx = jailFx;
          jailFx = null;
          camLamps.forEach((lamp) => { lamp.material.emissiveIntensity = 0; });
          if (fx.why === "speed") {
            social.speedStrikes = (social.speedStrikes || 0) + 1;
            if (social.speedStrikes >= 5) {
              social.speedStrikes = 0;
              renderWantedStars();
              jailLockUp(fx.why, fx.mph, fx.limit);
            } else {
              renderWantedStars();
              speedWarning(fx.mph, fx.limit, social.speedStrikes);
            }
          } else {
            jailLockUp(fx.why, fx.mph, fx.limit);
          }
        }
      }

      // Margot in the cell
      const jailed = margotJailed();
      jailDoorCollider.active = jailed;
      if (jailWas && !jailed && social.jailDay) {
        // Morning has come: the day is served and the cell door is open
        social.jailDay = 0;
        toast("You've served your day. The cell door is open. Off you go!", 4500);
      }
      jailWas = jailed;
      if (!jailed) return;
      const P = player.position, c = JAIL.cell;
      if (!sleeping && (P.x < c.minX - 0.6 || P.x > c.maxX + 0.6 || P.z < c.minZ - 0.6 || P.z > c.maxZ + 0.6)) {
        // No escaping (not even with Reset Character)
        if (driving) exitCar();
        P.set(JAIL.inside.x, 0.2, JAIL.inside.z);
        velocity.set(0, 0, 0);
        toast("No escaping! You're in the cell until morning");
      }
      // Olivia sneaks a cookie through the bars
      if (jailCookieAt > 0 && dogTime > jailCookieAt && !talkingTo && !sleeping) {
        jailCookieAt = -1;
        const cellmate = olivia === p;
        if (!cellmate && !olivia.following && !olivia.onStage) {
          olivia.onStage = true;
          olivia.walking = false;
          olivia.path = null;
          olivia.group.position.set(JAIL_X + 1.3, 0.2, station.zf(7));
          olivia.group.rotation.y = Math.PI / 2;
          storyLater(9, () => {
            // then she slips out again and goes back to her day
            olivia.onStage = false;
            olivia.goal = null;
            olivia.place = null;
            olivia.exit = [[JAIL_X, station.zf(2.2)], [JAIL_X, 9.4]];
            olivia.exitLane = LANE_N;
          });
        }
        if (cellmate || olivia.onStage) {
          const line = cellmate ? "Psst, cellmate! I saved you half my cookie." : "Psst! Margot! I smuggled you a cookie. Don't tell Fat Daddy!";
          npcSay(olivia, line, 6);
          logChat("Olivia", line);
          addItem("cookie");
          spawnHeart(olivia.group.position.x, olivia.group.position.y + 4.2, olivia.group.position.z);
        }
      }
    }

    // ==================================================================
    // The daily delivery man, Margot's pink e-scooter, and Sir Cuddles the celebrity teddy
    // ==================================================================
    function squishName(id) {
      return SQUISHIES[id].name + (SQUISHIES[id].plain ? "" : " squishie");
    }
    social.deliveryDay = 0;        // the last day the delivery man came
    social.parcel = 0;             // the day of the unopened parcel on Margot's porch (0 = none)
    social.parcelOpenDay = 0;
    social.autographs = 0;
    social.autoDay = 0;
    social.goldTeddy = false;

    // ---- A puff of confetti (one small pool of pieces, reused) ----
    const confetti = [];
    (function () {
      const geo = new THREE.PlaneGeometry(0.16, 0.22);
      [0xff5fa2, 0xffd84d, 0x8fd3ff, 0x7fe0a0, 0xc9a8f0, 0xff9a3c].forEach((hex) => {
        const mat = new THREE.MeshBasicMaterial({ color: hex, side: THREE.DoubleSide });
        for (let i = 0; i < 4; i++) {
          const m = new THREE.Mesh(geo, mat);
          m.visible = false;
          scene.add(m);
          confetti.push({ m, vx: 0, vy: 0, vz: 0, life: 0 });
        }
      });
    })();
    function puffConfetti(x, y, z) {
      confetti.forEach((c) => {
        c.m.position.set(x, y, z);
        c.m.visible = true;
        const a = Math.random() * Math.PI * 2, sp = 1.5 + Math.random() * 3;
        c.vx = Math.cos(a) * sp;
        c.vz = Math.sin(a) * sp;
        c.vy = 4 + Math.random() * 4;
        c.life = 1.1 + Math.random() * 0.5;
      });
    }

    // ---- Daily Spin Wheel: a free spin once a day, just outside the house ----
    const SPIN_SPOT = { x: 24, z: 9.5 };
    const SPIN_SEGMENTS = [
      { kind: "coins", amount: 20, icon: "🪙", color: "#ffd23f" },
      { kind: "squishie", icon: "🧸", color: "#ff6fa8" },
      { kind: "coins", amount: 50, icon: "💰", color: "#7cff6a" },
      { kind: "hat", icon: "🎉", color: "#4fd2ff" },
      { kind: "coins", amount: 20, icon: "🪙", color: "#ffd23f" },
      { kind: "squishie", icon: "🧸", color: "#ff6fa8" },
      { kind: "coins", amount: 80, icon: "💰", color: "#b24fff" },
      { kind: "hat", icon: "🎉", color: "#4fd2ff" }
    ];
    const SPIN_WEIGHTS = [3, 1, 3, 1, 2, 1, 2, 1];
    function makeSpinWheelTexture() {
      const size = 512;
      const c = document.createElement("canvas");
      c.width = size; c.height = size;
      const ctx = c.getContext("2d");
      const cx = size / 2, cy = size / 2, r = size / 2 - 6;
      const n = SPIN_SEGMENTS.length;
      SPIN_SEGMENTS.forEach((seg, i) => {
        const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, r, a0, a1);
        ctx.closePath();
        ctx.fillStyle = seg.color;
        ctx.fill();
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate((a0 + a1) / 2);
        ctx.font = "bold 56px Arial, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(seg.icon, r * 0.62, 0);
        ctx.restore();
      });
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
      return new THREE.CanvasTexture(c);
    }
    const wheelPost = addBox(0.3, 2.6, 0.3, SPIN_SPOT.x, 1.3, SPIN_SPOT.z, lampMetalMat, { solid: true, castShadow: true });
    const wheelBacking = new THREE.Mesh(new THREE.CircleGeometry(2.35, 32), M(0x2c3e70, 0.6));
    wheelBacking.position.set(SPIN_SPOT.x, 2.6, SPIN_SPOT.z - 0.17);
    scene.add(wheelBacking);
    const wheelMesh = new THREE.Mesh(new THREE.CircleGeometry(2.2, 32), new THREE.MeshStandardMaterial({ map: makeSpinWheelTexture(), roughness: 0.5 }));
    wheelMesh.position.set(SPIN_SPOT.x, 2.6, SPIN_SPOT.z - 0.14);
    scene.add(wheelMesh);
    const wheelPointer = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.42, 3), M(0xff2fb0, 0.4));
    wheelPointer.position.set(SPIN_SPOT.x, 2.6 + 2.35, SPIN_SPOT.z - 0.1);
    wheelPointer.rotation.z = Math.PI;
    scene.add(wheelPointer);
    makeSignBoard(["Daily Spin!"], 3.2, 0.7, "#ff2fb0", "#ffffff", 56, SPIN_SPOT.x, 2.6 + 3.0, SPIN_SPOT.z - 0.1, false);
    let spinState = null;
    function spinWheelInteract() {
      if (social.spinDay === dayCount) {
        toast("Come back tomorrow for another free spin!", 2600);
        return;
      }
      if (spinState) return;
      let total = 0;
      SPIN_WEIGHTS.forEach((w) => (total += w));
      let r = Math.random() * total, idx = 0;
      for (; idx < SPIN_WEIGHTS.length - 1; idx++) {
        if (r < SPIN_WEIGHTS[idx]) break;
        r -= SPIN_WEIGHTS[idx];
      }
      const n = SPIN_SEGMENTS.length;
      const targetAngle = wheelMesh.rotation.z - Math.PI * 2 * 4 - ((idx + 0.5) / n) * Math.PI * 2;
      spinState = { t: 0, duration: 3.2, from: wheelMesh.rotation.z, to: targetAngle, idx };
      social.spinDay = dayCount;
      tone("sawtooth", 200, 80, 3.0, 0.05);
    }
    function grantSpinPrize(seg) {
      if (seg.kind === "coins") {
        coins += seg.amount;
        renderHotbar();
        toast("🎉 The wheel landed on " + seg.amount + " coins!", 3000);
      } else if (seg.kind === "hat") {
        addCloset("partyhat", false);
        toast("🎉 The wheel landed on a Party Hat! Check your Wardrobe.", 3000);
      } else {
        const pool = SQUISH_SHOP.concat(ARCADE_SQUISHIE_BY_THEME);
        addSquishie(pool[Math.floor(Math.random() * pool.length)]);
        renderBag();
        toast("🎉 The wheel landed on a mystery squishie! Check your Bag.", 3000);
      }
      puffConfetti(SPIN_SPOT.x, 2.6, SPIN_SPOT.z + 0.4);
    }
    function updateSpinWheel(dt) {
      if (!spinState) return;
      spinState.t += dt;
      const p = Math.min(1, spinState.t / spinState.duration);
      const eased = 1 - Math.pow(1 - p, 3); // ease-out, so it slows to a stop
      wheelMesh.rotation.z = spinState.from + (spinState.to - spinState.from) * eased;
      if (p >= 1) {
        grantSpinPrize(SPIN_SEGMENTS[spinState.idx]);
        spinState = null;
      }
    }

    // ---- The delivery man ----
    const PORCH = {
      margot: { x: 0, n: true }, dotty: { x: -36, n: true }, olivia: { x: 40, n: true }, poppy: { x: 64, n: true },
      stella: { x: 0 }, freya: { x: 28 }, megan: { x: 52 }, eve: { x: 76 }, coco: { x: COCO_HOME_X }
    };
    const PARCEL_SPOT = { x: 1.7, z: 7.7 };
    const cardboard = M(0xc9a26b, 0.9);
    const parcelTape = M(0x8a6a3c, 0.8);
    function makeParcel(size, pink) {
      const g = new THREE.Group();
      const box = new THREE.Mesh(new THREE.BoxGeometry(size, size * 0.7, size * 0.8), cardboard);
      box.position.y = size * 0.35;
      box.castShadow = true;
      const tape = new THREE.Mesh(new THREE.BoxGeometry(size * 1.02, size * 0.72, size * 0.16), pink ? M(0xff5fa2, 0.6) : parcelTape);
      tape.position.y = size * 0.35;
      g.add(box, tape);
      return g;
    }
    const margotParcel = makeParcel(1.0, true);
    margotParcel.position.set(PARCEL_SPOT.x, 0.12, PARCEL_SPOT.z);
    margotParcel.visible = false;
    scene.add(margotParcel);
    const doorParcels = [0, 1, 2].map(() => {
      const p = makeParcel(0.7, false);
      p.visible = false;
      scene.add(p);
      return p;
    });
    const courier = (function () {
      const g = new THREE.Group();
      g.visible = false;
      scene.add(g);
      const doll = buildDoll(g, {
        male: true, skin: "#e0b08c", top: 0x1e9bff, trousers: 0x2a3140,
        hair: 0x2a1a12, hairDeep: 0x160d09, hairFront: 0x2a1a12, hairFront2: 0x2a1a12, hairMinY: 2.92, locks: false
      });
      const tag = makeNameTag("Delivery Man", "#8fd3ff");
      tag.position.y = 4.9;
      g.add(tag);
      // A blue cap, and a wobbling tower of boxes with a tiny scanner perched on top
      const blue = M(0x1e9bff, 0.6);
      const cap = new THREE.Mesh(sqBall, blue);
      cap.scale.set(1.12, 0.6, 1.12);
      cap.position.set(0, 3.22, 0);
      const peak = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.06, 0.5), blue);
      peak.position.set(0, 3.16, 0.62);
      doll.head.add(cap, peak);
      const stack = new THREE.Group();
      stack.position.set(0, 1.25, 0.72);
      const boxes = [1.0, 0.85, 0.7, 0.55].map((s, i) => {
        const b = makeParcel(s, false);
        b.position.y = [0, 0.7, 1.3, 1.8][i];
        b.rotation.y = i * 0.4;
        stack.add(b);
        return b;
      });
      const scanner = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.08, 0.26), M(0x16181d, 0.4));
      stack.add(scanner);
      g.add(stack);
      const flash = new THREE.Mesh(sqBall, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 }));
      flash.visible = false;
      scene.add(flash);
      return { group: g, doll, stack, boxes, scanner, flash, walk: 0 };
    })();
    let delivery = null;           // the round in progress
    const COURIER_LINES = ["Can't stop! Forty parcels before lunch!", "Sign here. Actually, no time. Bye!", "Is this number 7? Everything is number 7.", "Parcel for Margot! Lovely doormat, by the way."];
    const DAD_NOTES = [
      "Tidy your room! Love, Dad x", "Found this behind the sofa. It's a parcel. Love, Dad x",
      "If anyone asks, I was NOT looking for a pub. Love, Dad x", "Twenty's plenty! Love, your favourite bobby x"
    ];
    // Margot's porch plus two or three neighbours, different every day
    function deliveryStops() {
      const ids = Object.keys(PORCH).filter((id) => id !== "margot");
      let seed = dayCount * 7919 + 13;
      const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
      for (let i = ids.length - 1; i > 0; i--) {
        const j = Math.floor(rnd() * (i + 1));
        const t = ids[i];
        ids[i] = ids[j];
        ids[j] = t;
      }
      const picks = ids.slice(0, 2 + (rnd() < 0.5 ? 1 : 0)).concat(["margot"]);
      return picks.map((id, k) => {
        const p = PORCH[id];
        return { id, x: p.x, n: !!p.n, sx: p.x + (p.n ? 1.2 : -1.2), sz: p.n ? 8.7 : 29.3, px: id === "margot" ? PARCEL_SPOT.x : p.x + (p.n ? 1.7 : -1.7), pz: id === "margot" ? PARCEL_SPOT.z : p.n ? 7.7 : 30.3, slot: k };
      }).sort((a, b) => a.x - b.x);
    }
    function dropParcel(stop) {
      if (stop.id === "margot") {
        social.parcel = dayCount;
        toast("📦 A parcel has arrived on your porch!", 3500);
      } else {
        const p = doorParcels[stop.slot];
        if (p) {
          p.position.set(stop.px, 0.12, stop.pz);
          p.visible = true;
        }
      }
    }
    function startDelivery(instant) {
      social.deliveryDay = dayCount;
      doorParcels.forEach((p) => (p.visible = false));
      const stops = deliveryStops();
      if (instant) {
        stops.forEach(dropParcel);
        return;
      }
      // West gate, each porch in turn (crossing the road where needed), then off past the east gate
      const pts = [[-50, LANE_N]];
      let lane = LANE_N;
      stops.forEach((s) => {
        const L = s.n ? LANE_N : LANE_S;
        if (L !== lane) {
          pts.push([s.sx - 4, lane], [s.sx - 4, L]);
          lane = L;
        }
        pts.push([s.sx, lane], [s.sx, s.sz, s], [s.sx, lane]);
      });
      pts.push([262, lane]);
      delivery = { pts, i: 1, wait: 0, stop: null, left: stops.slice() };
      const c = courier;
      c.group.position.set(pts[0][0], 0, pts[0][1]);
      c.group.visible = true;
      c.boxes.forEach((b, k) => (b.visible = k < stops.length));
      c.scanner.position.set(0.1, [0.75, 1.32, 1.82, 2.22][stops.length - 1], 0.1);
    }
    function finishDelivery() {
      if (!delivery) return;
      delivery.left.forEach(dropParcel);
      delivery = null;
      courier.group.visible = false;
      courier.flash.visible = false;
    }
    function updateDelivery(dt) {
      if (social.deliveryDay !== dayCount && dayHour >= 8.5 && !delivery) startDelivery(dayHour >= 9.5 || sleeping);
      // Neighbours take their parcels in at lunchtime
      if (dayHour >= 13 && doorParcels[0].visible | doorParcels[1].visible | doorParcels[2].visible) doorParcels.forEach((p) => (p.visible = false));
      if (social.deliveryDay === dayCount && !delivery && social.parcelOpenDay !== dayCount && social.parcel !== dayCount) social.parcel = dayCount;
      if (margotParcel.visible !== social.parcel > 0) margotParcel.visible = social.parcel > 0;
      if (!delivery) return;
      const c = courier, g = c.group.position, P = player.position;
      // Nobody watching anywhere along his round: the parcels simply arrive
      if (Math.hypot(P.x - g.x, P.z - g.z) > 95 && delivery.left.every((s) => Math.hypot(P.x - s.sx, P.z - s.sz) > 95)) {
        finishDelivery();
        return;
      }
      c.stack.rotation.z = Math.sin(dogTime * 7) * 0.07;
      c.stack.rotation.x = Math.sin(dogTime * 5.3) * 0.04;
      c.doll.leftArm.rotation.x = -1.35;
      c.doll.rightArm.rotation.x = -1.35;
      if (delivery.stop) {
        // Lightning fast knock, parcel down, photo of the doormat, gone
        const s = delivery.stop;
        const before = delivery.wait;
        delivery.wait += dt;
        c.doll.leftLeg.rotation.x = 0;
        c.doll.rightLeg.rotation.x = 0;
        if (before < 0.9 && delivery.wait >= 0.9) {
          say("courier", c.group, 4.6, "Delivery Man", "Photo of the doormat. Lovely!", 2.4);
          c.flash.position.set(s.px, 1.2, s.pz);
          c.flash.visible = true;
        }
        if (c.flash.visible) {
          const k = (delivery.wait - 0.9) / 0.25;
          c.flash.scale.setScalar(0.3 + k * 1.6);
          c.flash.material.opacity = Math.max(0, 0.9 - k);
          if (k >= 1) c.flash.visible = false;
        }
        if (delivery.wait > 1.9) {
          delivery.stop = null;
          c.flash.visible = false;
        }
        return;
      }
      const wp = delivery.pts[delivery.i];
      const dx = wp[0] - g.x, dz = wp[1] - g.z;
      const d = Math.hypot(dx, dz);
      const step = 11 * dt;
      if (d <= step) {
        g.x = wp[0];
        g.z = wp[1];
        delivery.i++;
        if (wp[2]) {
          const s = wp[2];
          delivery.stop = s;
          delivery.wait = 0;
          delivery.left = delivery.left.filter((q) => q !== s);
          dropParcel(s);
          c.boxes[delivery.left.length].visible = false;
          c.scanner.position.y = Math.max(0.2, [0.2, 0.75, 1.32, 1.82][delivery.left.length]);
          c.group.rotation.y = s.n ? Math.PI : 0;
          say("courier", c.group, 4.6, "Delivery Man", "Knock knock! Parcel!", 1.2);
          if (Math.hypot(P.x - g.x, P.z - g.z) < 45) {
            tone("square", 190, 130, 0.05, 0.14);
            tone("square", 190, 130, 0.05, 0.14, 0.12);
            tone("square", 190, 130, 0.05, 0.14, 0.24);
          }
        }
        if (delivery.i >= delivery.pts.length) finishDelivery();
        return;
      }
      g.x += (dx / d) * step;
      g.z += (dz / d) * step;
      c.group.rotation.y = Math.atan2(dx, dz);
      c.walk += dt * 15;
      const sw = Math.sin(c.walk) * 0.8;
      c.doll.leftLeg.rotation.x = sw;
      c.doll.rightLeg.rotation.x = -sw;
    }
    function openParcel() {
      if (!social.parcel) return;
      social.parcel = 0;
      social.parcelOpenDay = dayCount;
      puffConfetti(PARCEL_SPOT.x, 1.0, PARCEL_SPOT.z);
      tone("triangle", 520, 1040, 0.18, 0.14);
      tone("triangle", 780, 1560, 0.22, 0.12, 0.12);
      const roll = Math.random();
      if (roll < 0.4) {
        const win = [15, 20, 25, 30, 40][Math.floor(Math.random() * 5)];
        coins += win;
        renderHotbar();
        toast("📦 Surprise! " + win + " bonus Girlblox", 3500);
        margotSay("Ooh, " + win + " Girlblox! Best parcel ever.", 4);
      } else if (roll < 0.65) {
        addItem("cookie");
        toast("📦 Surprise! A free cookie", 3500);
        margotSay("A cookie! Still warm. Thank you, mystery parcel.", 4);
      } else if (roll < 0.85) {
        const note = DAD_NOTES[Math.floor(Math.random() * DAD_NOTES.length)];
        coins += 5;
        renderHotbar();
        toast("📦 A note from Dad: \"" + note + "\" (and 5 Girlblox)", 5500);
        margotSay("It's a note from Dad. Ha!", 4);
      } else {
        const id = SQUISH_SHOP[Math.floor(Math.random() * SQUISH_SHOP.length)];
        addSquishie(id);
        toast("📦 Surprise! A mystery squishie: " + squishName(id), 4000);
        margotSay("A mystery squishie! Squiiiish!", 4);
      }
      saveGame(true);
    }

    // ---- Margot's pink e-scooter ----
    const scooter = new THREE.Group();
    (function () {
      const pink = M(0xff5fa2, 0.45);
      const dark = M(0x26262c, 0.7);
      const part = (geo, mat, x, y, z) => {
        const m = new THREE.Mesh(geo, mat);
        m.position.set(x, y, z);
        m.castShadow = true;
        scooter.add(m);
        return m;
      };
      part(new THREE.BoxGeometry(0.5, 0.1, 1.7), pink, 0, 0.2, 0);                        // deck
      const wheel = new THREE.CylinderGeometry(0.24, 0.24, 0.14, 14);
      part(wheel, dark, 0, 0.24, 0.95).rotation.z = Math.PI / 2;
      part(wheel, dark, 0, 0.24, -0.95).rotation.z = Math.PI / 2;
      part(new THREE.CylinderGeometry(0.05, 0.05, 2.0, 8), metalMat, 0, 1.2, 0.86).rotation.x = -0.12;   // stem
      part(new THREE.BoxGeometry(1.0, 0.08, 0.08), dark, 0, 2.2, 0.74);                  // handlebars
      [-0.5, 0.5].forEach((x) => part(new THREE.BoxGeometry(0.16, 0.1, 0.1), pink, x, 2.2, 0.74));
      // Front basket for Winnie
      part(new THREE.BoxGeometry(0.8, 0.06, 0.6), trimWhite, 0, 1.45, 1.25);
      part(new THREE.BoxGeometry(0.8, 0.4, 0.05), trimWhite, 0, 1.65, 1.55);
      part(new THREE.BoxGeometry(0.8, 0.4, 0.05), trimWhite, 0, 1.65, 0.95);
      part(new THREE.BoxGeometry(0.05, 0.4, 0.6), trimWhite, -0.4, 1.65, 1.25);
      part(new THREE.BoxGeometry(0.05, 0.4, 0.6), trimWhite, 0.4, 1.65, 1.25);
      part(new THREE.SphereGeometry(0.09, 8, 6), new THREE.MeshStandardMaterial({ color: 0xfff6c8, emissive: 0xfff0a0, emissiveIntensity: 0.8 }), 0, 2.0, 0.92);
    })();
    const SCOOTER_HOME = { x: 4.6, z: 8.9, yaw: 0.5 };
    scooter.position.set(SCOOTER_HOME.x, 0, SCOOTER_HOME.z);
    scooter.rotation.y = SCOOTER_HOME.yaw;
    scene.add(scooter);
    let scooting = false;
    let scooterDog = false;        // Winnie is in the basket
    let scootLastX = 0;
    let scootFizzAt = -999;
    let camConfused = 0;
    function startScooter() {
      if (scooting || driving || sitting || sleeping || gig || dance || quiz || margotJailed()) return;
      if (talkingTo) endConvo();
      scooterDog = dogDistance() < 16;
      player.position.set(scooter.position.x, player.position.y, scooter.position.z);
      player.rotation.y = scooter.rotation.y;
      player.add(scooter);
      scooter.position.set(0, 0, 0.1);
      scooter.rotation.y = 0;
      scooting = true;
      scootLastX = player.position.x;
      if (scooterDog) dogHappy = 2.2;
      toast(scooterDog ? "Whee! Winnie has hopped into the basket" : "Whee! Off we go", 2400);
    }
    function stopScooter() {
      if (!scooting) return;
      scooting = false;
      const yaw = player.rotation.y;
      scene.add(scooter);
      scooter.position.set(player.position.x + Math.cos(yaw) * 1.1, groundHeight(player.position.x, player.position.z), player.position.z - Math.sin(yaw) * 1.1);
      scooter.rotation.y = yaw;
      if (scooterDog) dog.position.set(player.position.x - Math.cos(yaw) * 1.4, 0, player.position.z + Math.sin(yaw) * 1.4);
      scooterDog = false;
    }
    function updateScooter(dt) {
      if (camConfused > 0) {
        camConfused -= dt;
        const flicker = camConfused > 0 && Math.random() < 0.5 ? 2.5 : 0;
        camLamps.forEach((lamp) => { lamp.material.emissiveIntensity = flicker; });
      }
      if (!scooting) return;
      if (driving || sitting || sleeping || gig || dance || quiz || margotJailed()) {
        stopScooter();
        return;
      }
      // The speed cameras have no idea what to do with a scooter
      const x = player.position.x;
      const crossedACam = JAIL.zones.some((zone) => (scootLastX - zone.camX) * (x - zone.camX) < 0);
      if (crossedACam && player.position.z > 8 && player.position.z < 30 && dogTime - scootFizzAt > 12) {
        scootFizzAt = dogTime;
        camConfused = 1.2;
        tone("sawtooth", 900, 110, 0.5, 0.1);
        tone("square", 320, 70, 0.35, 0.07, 0.3);
        const line = "Nice scooter, Margot!";
        npcSay(fatDaddy, line, 4);
        logChat("Fat Daddy", line);
        toast("The speed camera fizzles in confusion. Fat Daddy waves: \"" + line + "\"", 3800);
      }
      scootLastX = x;
    }

    // ---- Sir Cuddles, the giant teddy bear squishie (in Squish Squish every second day) ----
    const CUDDLES = { x: SQ_X + 2.9, z: 0.4 };
    const cuddles = new THREE.Group();
    let cuddlesArm = null;
    (function () {
      const fur = M(0x9a6a43, 0.95), pale = M(0xe9c9a0, 0.9), dark = M(0x16181d, 0.25), red = M(0xe0202f, 0.5);
      const ball = (mat, x, y, z, sx, sy, sz, parent) => {
        const m = new THREE.Mesh(sqBall, mat);
        m.scale.set(sx * 2, sy * 2, sz * 2);
        m.position.set(x, y, z);
        m.castShadow = true;
        (parent || cuddles).add(m);
        return m;
      };
      ball(fur, 0, 1.25, 0, 1.05, 1.15, 0.95);                    // tummy
      ball(pale, 0, 1.2, 0.72, 0.6, 0.7, 0.3);
      ball(fur, 0, 2.85, 0, 0.82, 0.76, 0.78);                    // head
      ball(fur, -0.62, 3.5, 0, 0.28, 0.28, 0.16);
      ball(fur, 0.62, 3.5, 0, 0.28, 0.28, 0.16);
      ball(pale, 0, 2.66, 0.66, 0.34, 0.26, 0.26);                // muzzle
      ball(dark, 0, 2.76, 0.9, 0.09, 0.07, 0.06);
      ball(fur, -0.5, 0.3, 0.45, 0.4, 0.3, 0.55);                 // feet
      ball(fur, 0.5, 0.3, 0.45, 0.4, 0.3, 0.55);
      ball(fur, -1.05, 1.7, 0.15, 0.3, 0.62, 0.3).rotation.z = -0.5;
      cuddlesArm = new THREE.Group();                             // the waving arm
      cuddlesArm.position.set(0.85, 2.1, 0.1);
      ball(fur, 0.25, -0.45, 0, 0.3, 0.62, 0.3, cuddlesArm);
      cuddlesArm.rotation.z = 0.5;
      cuddles.add(cuddlesArm);
      // Celebrity sunglasses and a bright red bow tie
      ball(dark, -0.32, 3.0, 0.66, 0.26, 0.17, 0.08);
      ball(dark, 0.32, 3.0, 0.66, 0.26, 0.17, 0.08);
      const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.06, 0.06), dark);
      bridge.position.set(0, 3.04, 0.74);
      cuddles.add(bridge);
      [-1, 1].forEach((s) => {
        const wing = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.42, 10), red);
        wing.position.set(s * 0.26, 2.2, 0.72);
        wing.rotation.z = s * Math.PI / 2;
        cuddles.add(wing);
      });
      ball(red, 0, 2.2, 0.76, 0.1, 0.1, 0.08);
      const tag = makeNameTag("Sir Cuddles", "#ffd76a");
      tag.position.y = 4.4;
      cuddles.add(tag);
    })();
    cuddles.position.set(CUDDLES.x, 0.2, CUDDLES.z);
    cuddles.visible = false;
    scene.add(cuddles);
    const cuddlesCollider = { minX: CUDDLES.x - 1.0, maxX: CUDDLES.x + 1.0, minY: 0, maxY: 4, minZ: CUDDLES.z - 0.9, maxZ: CUDDLES.z + 0.9, active: false };
    colliders.push(cuddlesCollider);
    let cuddlesWave = 0;
    let cuddlesWhisperDay = 0;
    function cuddlesHere() {
      return dayCount % 2 === 0 && dayHour >= 9 && dayHour < 19;
    }
    // On his visiting days Dyer hovers beside him like a nervous bodyguard
    const dyerCounterSpots = dyer.routine.counter.spots;
    const dyerGuardSpots = [[SQ_X + 4.9, dyer.home.z], [SQ_X + 4.9, 2.2], [SQ_X + 5.6, 0.6], [SQ_X + 4.9, 2.2]];
    const CUDDLES_HYPE = {
      olivia: "Margot! Sir Cuddles is at Squish Squish! A real celebrity, on OUR street!",
      megan: "Darling, have you SEEN Sir Cuddles? The sunglasses! The bow tie! Iconic.",
      stella: "Sir who? Never heard of him. ...Is he still in Squish Squish? Not that I care. Does my tiara look good in photos?",
      dyer: "Gentle squishes only, Margot, he is very famous."
    };
    function cuddlesLine(npc) {
      if (!CUDDLES_HYPE[npc.id] || !cuddlesHere() || npc.hypeDay === dayCount) return null;
      npc.hypeDay = dayCount;
      return CUDDLES_HYPE[npc.id];
    }
    function askAutograph() {
      if (!cuddlesHere()) return;
      cuddlesWave = 1.8;
      tone("sine", 230, 95, 0.5, 0.2);
      tone("sine", 180, 80, 0.35, 0.15, 0.4);
      say("cuddles", cuddles, 4.6, "Sir Cuddles", "*SQUEEEAK*", 3);
      if (social.autoDay === dayCount) {
        toast("Sir Cuddles has already signed for you today. He gives you a celebrity wave instead", 3500);
        return;
      }
      social.autoDay = dayCount;
      social.autographs = (social.autographs || 0) + 1;
      addSquishie("autograph");
      spawnHeart(CUDDLES.x, 4.6, CUDDLES.z);
      if (social.autographs >= 3 && !social.goldTeddy) {
        social.goldTeddy = true;
        addSquishie("goldteddy");
        puffConfetti(player.position.x, 3, player.position.z);
        toast("Three autographs! Sir Cuddles gives you a rare miniature Golden Teddy squishie", 5000);
        margotSay("A golden teddy! I'm his biggest fan.", 4);
      } else {
        toast("Sir Cuddles signed a shiny autograph card for your bag" + (social.goldTeddy ? "" : " (" + social.autographs + " of 3)"), 4000);
        margotSay("He signed it! Thank you, Sir Cuddles!", 4);
      }
      saveGame(true);
    }
    function updateCuddles(dt) {
      const here = cuddlesHere();
      if (cuddles.visible !== here) {
        cuddles.visible = here;
        cuddlesCollider.active = here;
        dyer.routine.counter.spots = here ? dyerGuardSpots : dyerCounterSpots;
        dyer.routine.counter.ring = here;
        dyer.ringIdx = dyerGuardSpots.length - 1;
        dyer.pause = 0;
      }
      if (!here) return;
      const d = Math.hypot(player.position.x - CUDDLES.x, player.position.z - CUDDLES.z);
      if (d > 40) return;
      // A proud little waddle on the spot, and a dramatic wave for fans
      cuddles.rotation.z = Math.sin(dogTime * 2.2) * 0.05;
      cuddles.rotation.y = Math.sin(dogTime * 0.7) * 0.2;
      if (cuddlesWave > 0) {
        cuddlesWave -= dt;
        cuddlesArm.rotation.z = 2.3 + Math.sin(dogTime * 11) * 0.35;
      } else cuddlesArm.rotation.z += (0.5 - cuddlesArm.rotation.z) * Math.min(1, dt * 6);
      if (d < 7 && cuddlesWhisperDay !== dayCount && !talkingTo && !shopOpen) {
        cuddlesWhisperDay = dayCount;
        dyer.hypeDay = dayCount;
        npcSay(dyer, CUDDLES_HYPE.dyer, 5);
        logChat("Dyer", CUDDLES_HYPE.dyer);
      }
    }

    function considerExtras(consider, d2, P) {
      if (social.parcel) consider({ type: "parcel" }, d2(PARCEL_SPOT.x, PARCEL_SPOT.z), 2.8);
      if (!scooting) consider({ type: "scooter" }, d2(scooter.position.x, scooter.position.z), 2.6);
      if (cuddles.visible) consider({ type: "cuddles" }, d2(CUDDLES.x, CUDDLES.z + 1.2), 3.2);
      if (delivery) consider({ type: "courier" }, d2(courier.group.position.x, courier.group.position.z), 3.2);
      consider({ type: "arcade" }, d2(ARCADE_MACHINE.frontX, ARCADE_MACHINE.frontZ), 3.6);
      consider({ type: "clawmachine" }, d2(CLAW_MACHINE.frontX, CLAW_MACHINE.frontZ), 3.6);
      consider({ type: "spinwheel" }, d2(SPIN_SPOT.x, SPIN_SPOT.z), 3.2);
      if (nearPlane()) consider({ type: "plane" }, d2(plane.position.x, plane.position.z), 7);
    }
    function extrasPrompt(type, key) {
      if (type === "arcade") return "Press " + key + " to play Penny Falls (50p a go)";
      if (type === "clawmachine") return "Press " + key + " to play the Seaside Claw Machine (50p a go)";
      if (type === "spinwheel") return social.spinDay === dayCount ? "Come back tomorrow for another free spin!" : "Press " + key + " to spin the Daily Prize Wheel";
      if (type === "plane") return "Press " + key + " to fly the plane";
      if (type === "parcel") return "Press " + key + " to open your parcel";
      if (type === "scooter") return "Press " + key + " to ride your pink e-scooter";
      if (type === "cuddles") return "Press " + key + " to ask Sir Cuddles for his autograph";
      return "Press " + key + " to say hello to the delivery man";
    }
    function updateExtras(dt) {
      for (let i = 0; i < cyclingTVs.length; i++) {
        const tv = cyclingTVs[i];
        tv.hue = (tv.hue + dt * 0.12) % 1;
        tv.mat.color.setHSL(tv.hue, 0.75, 0.55);
        tv.mat.emissive.setHSL(tv.hue, 0.75, 0.32);
      }
      for (let i = 0; i < swingDoors.length; i++) {
        const sd = swingDoors[i];
        const near = Math.hypot(player.position.x - sd.x, player.position.z - sd.z) < sd.reach;
        const targetAngle = near ? sd.openAngle : 0;
        sd.pivot.rotation.y += (targetAngle - sd.pivot.rotation.y) * Math.min(1, dt * 5);
      }
      for (let i = 0; i < confetti.length; i++) {
        const c = confetti[i];
        if (c.life <= 0) continue;
        c.life -= dt;
        c.vy -= 9 * dt;
        c.m.position.x += c.vx * dt;
        c.m.position.y += c.vy * dt;
        c.m.position.z += c.vz * dt;
        c.m.rotation.x += dt * 9;
        c.m.rotation.y += dt * 7;
        if (c.life <= 0 || c.m.position.y < 0) {
          c.life = 0;
          c.m.visible = false;
        }
      }
      updateDelivery(dt);
      updateScooter(dt);
      updateCuddles(dt);
    }

    // ==================================================================
    // Random, harmless town events: every few minutes, something fun
    // happens on its own - Squishie Rain, a disco in the town square, or a
    // giant beach ball bouncing down the High Street. Purely for flavour:
    // none of them block anything, have a collider, or can hurt Margot.
    // ==================================================================
    let townEvent = null;
    let townEventTimer = 70 + Math.random() * 110;     // first event 70-180s after load
    let townEventLastKind = null;
    const TOWN_SQUARE = { x: 225, z: 10 };

    // -- Squishie Rain: coins fall from the sky and can be run under to collect --
    function startSquishieRain() {
      const drops = [];
      for (let i = 0; i < 22; i++) {
        const m = new THREE.Mesh(rainCoinGeo, rainCoinMat);
        m.rotation.x = Math.PI / 2;
        m.position.set(BOUNDS.minX + 20 + Math.random() * (BOUNDS.maxX - BOUNDS.minX - 40), 16 + Math.random() * 14, 2 + Math.random() * 22);
        m.castShadow = true;
        scene.add(m);
        drops.push({ m, vy: 0, collected: false });
      }
      townEvent = { kind: "rain", t: 0, duration: 16, drops };
      toast("🪙 Squishie Rain! Run under the falling coins!", 3200);
    }
    const COIN_MAGNET_RANGE = 6.5; // once this close, a coin starts drifting toward Margot
    const COIN_COLLECT_RANGE = 1.1;
    function updateSquishieRain(dt) {
      townEvent.drops.forEach((d) => {
        if (d.collected) return;
        if (d.m.position.y > COIN_FLOAT_Y) {
          d.vy -= 28 * dt;
          d.m.position.y = Math.max(COIN_FLOAT_Y, d.m.position.y + d.vy * dt);
        } else {
          // Landed: a gentle Sonic-ring hover, floating clear of the ground
          // instead of resting half-sunk into it.
          d.bob = (d.bob || 0) + dt * 2.4;
          d.m.position.y = COIN_FLOAT_Y + Math.sin(d.bob) * 0.08;
        }
        d.m.rotation.z += dt * 5;
        const dist = Math.hypot(player.position.x - d.m.position.x, player.position.z - d.m.position.z);
        if (dist < COIN_MAGNET_RANGE) {
          // Magnetic pull: the closer Margot gets, the faster it zips toward her,
          // so it feels like it's being drawn in rather than needing to be stood on.
          const pull = Math.min(1, dt * (9 + (COIN_MAGNET_RANGE - dist) * 2.2));
          d.m.position.x += (player.position.x - d.m.position.x) * pull;
          d.m.position.z += (player.position.z - d.m.position.z) * pull;
          d.m.position.y += (1.1 - d.m.position.y) * Math.min(1, dt * 6);
        }
        if (dist < COIN_COLLECT_RANGE) {
          d.collected = true;
          d.m.visible = false;
          coins += 10;
          renderHotbar();
          tone("triangle", 1400, 1900, 0.12, 0.08);
        }
      });
    }

    // -- Disco in the town square: flashing lights, and every NPC gets a wobble/spin --
    const DISCO_COLORS = [0xff4fa0, 0x4fd2ff, 0xfff24f, 0x7cff4f, 0xb24fff];
    function startDisco() {
      const lights = DISCO_COLORS.map((c, i) => {
        const l = new THREE.PointLight(c, 2.2, 30, 1.6);
        l.position.set(TOWN_SQUARE.x + (i - 2) * 9, 6, TOWN_SQUARE.z);
        scene.add(l);
        return l;
      });
      townEvent = { kind: "disco", t: 0, duration: 22, lights };
      toast("🕺 Disco in the town square! Everyone's dancing!", 3200);
    }
    function updateDisco(dt) {
      townEvent.lights.forEach((l, i) => {
        l.intensity = 1.1 + Math.abs(Math.sin(townEvent.t * 5 + i * 1.3)) * 2.4;
      });
      for (let i = 0; i < npcs.length; i++) {
        const n = npcs[i];
        if (n.jailed) continue;
        const s = 1 + Math.sin(townEvent.t * 8 + i * 1.7) * 0.1;
        n.group.scale.set(s, s, s);
        n.group.rotation.y += dt * (2.4 + (i % 2) * 1.6) * (i % 2 ? 1 : -1);
      }
    }
    function endDisco() {
      townEvent.lights.forEach((l) => scene.remove(l));
      npcs.forEach((n) => n.group.scale.set(1, 1, 1));
    }

    // -- A giant beach ball bounces down the High Street --
    function makeBeachBallTexture() {
      const c = document.createElement("canvas");
      c.width = 192; c.height = 96;
      const ctx = c.getContext("2d");
      const stripes = ["#ff4d4d", "#ffd23f", "#3fa9ff", "#3fff8f", "#ff4d4d", "#ffd23f", "#3fa9ff", "#3fff8f"];
      const w = c.width / stripes.length;
      stripes.forEach((hex, i) => { ctx.fillStyle = hex; ctx.fillRect(i * w, 0, w + 1, c.height); });
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, c.width, c.height * 0.1);
      ctx.fillRect(0, c.height * 0.9, c.width, c.height * 0.1);
      return new THREE.CanvasTexture(c);
    }
    const beachBall = new THREE.Mesh(new THREE.SphereGeometry(2.0, 20, 14), new THREE.MeshStandardMaterial({ map: makeBeachBallTexture(), roughness: 0.4 }));
    beachBall.visible = false;
    beachBall.castShadow = true;
    scene.add(beachBall);
    function startBeachBall() {
      const goingRight = Math.random() < 0.5;
      townEvent = {
        kind: "beachball", t: 0, duration: 20,
        startX: goingRight ? BOUNDS.minX + 10 : BOUNDS.maxX - 10,
        endX: goingRight ? BOUNDS.maxX - 10 : BOUNDS.minX + 10
      };
      beachBall.position.set(townEvent.startX, 2.0, 19);
      beachBall.visible = true;
      toast("🏖️ A giant beach ball is bouncing down the High Street!", 3200);
    }
    function updateBeachBall(dt) {
      const prog = Math.min(1, townEvent.t / townEvent.duration);
      beachBall.position.x = townEvent.startX + (townEvent.endX - townEvent.startX) * prog;
      beachBall.position.y = 2.0 + Math.abs(Math.sin(townEvent.t * 3.4)) * 2.2;
      beachBall.rotation.z -= dt * 3.2 * (townEvent.endX > townEvent.startX ? 1 : -1);
    }
    function endBeachBall() {
      beachBall.visible = false;
    }

    function townEventsAllowed() {
      return !quiz && !trade && !cabinetOpen && !arcadeOpen && !gig && !dance && !sleeping && !shopOpen && !talkingTo && !margotJailed();
    }
    function updateTownEvents(dt) {
      if (townEvent) {
        townEvent.t += dt;
        if (townEvent.kind === "rain") updateSquishieRain(dt);
        else if (townEvent.kind === "disco") updateDisco(dt);
        else if (townEvent.kind === "beachball") updateBeachBall(dt);
        if (townEvent.t >= townEvent.duration) {
          if (townEvent.kind === "disco") endDisco();
          else if (townEvent.kind === "beachball") endBeachBall();
          townEventLastKind = townEvent.kind;
          townEvent = null;
          townEventTimer = 180 + Math.random() * 180; // next one in 3-6 minutes
        }
        return;
      }
      townEventTimer -= dt;
      if (townEventTimer > 0) return;
      if (!townEventsAllowed()) { townEventTimer = 8; return; } // try again shortly
      const kinds = ["rain", "disco", "beachball"].filter((k) => k !== townEventLastKind);
      const kind = kinds[Math.floor(Math.random() * kinds.length)];
      if (kind === "rain") startSquishieRain();
      else if (kind === "disco") startDisco();
      else startBeachBall();
    }

    // ==================================================================
    // Following
    // ==================================================================
    function setFollow(npc, on) {
      if (npc.jailed) return "I can't, I'm locked in! You'd have to bail me out first.";
      if (npc.noFollow) return npc.noFollow;
      if (npc.counter && npc.goal === "inside") return "Not tonight, lovely. I've got my slippers on! See you at the café in the morning.";
      if (npc.counter) return "I can't leave the shop, but come and see me any time!";
      npc.following = on;
      npc.stuck = 0;
      if (PERSONAS[npc.id].followYes) return on ? PERSONAS[npc.id].followYes : PERSONAS[npc.id].followNo;
      if (npc === stella) return on ? "Fine. But only because I'm bored." : "Good. My feet hurt anyway.";
      return on ? "Okay! I'll follow you. Lead the way!" : "Okay! I'll wait here.";
    }
    function sendEveryoneHome() {
      npcs.forEach((n) => {
        n.following = false;
        // Start the day's routine afresh from the doorstep
        n.goal = undefined;
        n.path = null;
        n.walking = false;
        if (n.homeYaw !== undefined) n.baseYaw = n.homeYaw;
        n.group.position.set(n.home.x, n.home.y, n.home.z);
        n.group.rotation.y = n.baseYaw;
      });
    }
    // ---- Walking together: any number of neighbours can follow at once ----
    const followTagEl = document.getElementById("followTag");
    let followYaw = 0;             // the way the group is heading (follows Margot's facing while she walks)
    let followLastX = 0, followLastZ = 0;
    let followNames = "";
    function canFollow(n) {
      return !n.noFollow && !n.counter && !n.onStage && !n.jailed;
    }
    function followerCount() {
      let c = 0;
      for (let i = 0; i < npcs.length; i++) if (npcs[i].following) c++;
      return c;
    }
    // Everyone nearby who is able to follow joins in (or everyone following stops)
    function setFollowAll(on) {
      const names = [];
      npcs.forEach((n) => {
        if (!canFollow(n) || n.following === on) return;
        if (on && Math.hypot(player.position.x - n.group.position.x, player.position.z - n.group.position.z) > 30) return;
        n.following = on;
        n.stuck = 0;
        names.push(n.name);
      });
      return names;
    }
    // Places in the group: three abreast, row after row, behind Margot
    function followSlot(k, out) {
      const row = Math.floor(k / 3), col = k % 3;
      const side = (col === 0 ? 0 : col === 1 ? -1 : 1) * 1.9;
      const back = 2.8 + row * 2.0 + (col === 0 ? 0 : 0.5);
      const fx = Math.sin(followYaw), fz = Math.cos(followYaw);
      out.x = player.position.x - fx * back + fz * side;
      out.z = player.position.z - fz * back - fx * side;
      return out;
    }
    const followSpot = { x: 0, z: 0 };
    function updateFollowers(dt) {
      // The group only swings round behind Margot while she is actually walking
      if (Math.hypot(player.position.x - followLastX, player.position.z - followLastZ) > 0.01) {
        let turn = player.rotation.y - followYaw;
        while (turn > Math.PI) turn -= Math.PI * 2;
        while (turn < -Math.PI) turn += Math.PI * 2;
        followYaw += turn * Math.min(1, dt * 3);
      }
      followLastX = player.position.x;
      followLastZ = player.position.z;
      let place = 0, names = "";
      for (let i = 0; i < npcs.length; i++) {
        const n = npcs[i];
        const g = n.group;
        let moving = false;
        if (n.following) names += (names ? ", " : "") + n.name;
        if (n.following && !driving) {
          const slot = followSlot(place++, followSpot);
          const toMargot = Math.hypot(player.position.x - g.position.x, player.position.z - g.position.z);
          let dx = slot.x - g.position.x;
          let dz = slot.z - g.position.z;
          const dist = Math.hypot(dx, dz);
          if (toMargot > 45) {
            g.position.set(slot.x, 0, slot.z);
            resolveCollisions(g.position, 0.5);
          } else if (dist > (n.catchingUp ? 0.3 : 0.9)) {
            n.catchingUp = true;
            const speed = (toMargot > 8 ? 13 : 9) * (speedBoost > 0 ? 1.4 : 1);
            const bx = g.position.x, bz = g.position.z;
            const stepLen = Math.min(speed * dt, dist);
            g.position.x += (dx / dist) * stepLen;
            g.position.z += (dz / dist) * stepLen;
            g.position.y = 0;
            resolveCollisions(g.position, 0.5);
            const mx = g.position.x - bx, mz = g.position.z - bz;
            const moved = Math.hypot(mx, mz);
            moving = moved > stepLen * 0.15;
            n.stuck = moved < speed * dt * 0.4 ? n.stuck + dt : 0;
            if (n.stuck > 1.5 && toMargot > 5) {
              g.position.set(slot.x, 0, slot.z);
              resolveCollisions(g.position, 0.5);
              n.stuck = 0;
            } else if (n.stuck > 1.5) {
              // Their place is blocked (a wall, say) but they are close enough: wait here
              n.catchingUp = false;
              n.stuck = 0;
            }
            if (moved > 0.0005) {
              let diff = Math.atan2(mx, mz) - g.rotation.y;
              while (diff > Math.PI) diff -= Math.PI * 2;
              while (diff < -Math.PI) diff += Math.PI * 2;
              g.rotation.y += diff * Math.min(1, dt * 12);
            }
          } else {
            n.catchingUp = false;
            dx = player.position.x - g.position.x;
            dz = player.position.z - g.position.z;
            let diff = Math.atan2(dx, dz) - g.rotation.y;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            g.rotation.y += diff * Math.min(1, dt * 5);
          }
          g.position.y = groundHeight(g.position.x, g.position.z);
        }
        const d = n.doll;
        n.isMoving = moving;
        if (moving) {
          n.walk += dt * 11;
          const sw = Math.sin(n.walk) * 0.75;
          d.leftLeg.rotation.x = sw;
          d.rightLeg.rotation.x = -sw;
          d.leftArm.rotation.x = -sw * 0.85;
          d.rightArm.rotation.x = sw * 0.85;
        } else if (d.leftLeg.rotation.x !== 0) {
          d.leftLeg.rotation.x *= 0.8;
          d.rightLeg.rotation.x *= 0.8;
          d.leftArm.rotation.x *= 0.8;
          d.rightArm.rotation.x *= 0.8;
        }
      }
      // Nobody stands on anybody else's toes
      if (place > 1 && !driving) {
        for (let i = 0; i < npcs.length; i++) {
          if (!npcs[i].following) continue;
          for (let j = i + 1; j < npcs.length; j++) {
            if (!npcs[j].following) continue;
            const a = npcs[i].group.position, b = npcs[j].group.position;
            const ox = b.x - a.x, oz = b.z - a.z;
            const gap = Math.hypot(ox, oz);
            if (gap < 1.3 && gap > 0.001) {
              const push = (1.3 - gap) * 0.5;
              a.x -= (ox / gap) * push;
              a.z -= (oz / gap) * push;
              b.x += (ox / gap) * push;
              b.z += (oz / gap) * push;
            }
          }
        }
      }
      if (names !== followNames) {
        followNames = names;
        followTagEl.textContent = names ? "👣 With you (" + place + "): " + names : "";
        followTagEl.style.display = names ? "block" : "none";
      }
    }

    // ==================================================================
    // Clothes, handbags and jewellery
    // ==================================================================
    const PALETTE = [["Hot Pink", 0xff4f9a], ["Baby Pink", 0xffb3d1], ["Lilac", 0xc9a8f0], ["Purple", 0x8e5bd6], ["Sky Blue", 0x8fd3ff],
      ["Navy", 0x2c3e70], ["Mint", 0x9fe0c6], ["Emerald", 0x2e9e6b], ["Sunshine", 0xffd84d], ["Orange", 0xff9a3c],
      ["Coral", 0xff7f6e], ["Red", 0xe23b4e], ["Snow White", 0xf8f6f3], ["Cream", 0xfff1dc], ["Black", 0x1c1b20],
      ["Grey", 0x9aa0ab], ["Denim", 0x4f79b8], ["Teal", 0x2aa6a6], ["Gold", 0xe8b93c], ["Rose", 0xe88fb0]];
    const STYLES = {
      top: ["Tee", "Hoodie", "Crop Top", "Jumper"], bottom: ["Skirt", "Jeans", "Leggings", "Mini Skirt"],
      dress: ["Party Dress", "Sundress", "Ball Gown", "Pinafore"], shoes: ["Boots", "Trainers", "Heels", "Sandals"]
    };
    const CAT_INFO = {
      top: { label: "Tops", icon: "👚", price: 15 }, bottom: { label: "Bottoms", icon: "👖", price: 18 },
      dress: { label: "Dresses", icon: "👗", price: 30 }, shoes: { label: "Shoes", icon: "👢", price: 20 },
      bag: { label: "Handbags", icon: "👜", price: 35 }, jewel: { label: "Jewellery", icon: "💎", price: 0 }
    };
    const CATALOG = {};
    ["top", "bottom", "dress", "shoes"].forEach((cat) => {
      PALETTE.forEach(([nm, hex], i) => {
        const style = STYLES[cat][i % 4];
        CATALOG[cat + i] = { id: cat + i, cat, name: nm + " " + style, hex, price: CAT_INFO[cat].price, icon: CAT_INFO[cat].icon, trousers: style === "Jeans" || style === "Leggings" };
      });
    });
    [0, 2, 4, 6, 8, 11, 12, 14, 18, 19].forEach((pi, i) => {
      CATALOG["bag" + i] = { id: "bag" + i, cat: "bag", kind: "bag", name: PALETTE[pi][0] + " Handbag", hex: PALETTE[pi][1], price: 35, icon: "👜", gift: true };
    });
    [["Gold Bracelet", "bracelet", 0xf7d060, 40, "📿"], ["Silver Bracelet", "bracelet", 0xe8ebf0, 35, "📿"], ["Pink Charm Bracelet", "bracelet", 0xff8fc0, 45, "📿"],
     ["Gold Hoop Earrings", "earrings", 0xf7d060, 40, "✨"], ["Pink Heart Earrings", "earrings", 0xff5fa2, 45, "💗"],
     ["Pearl Necklace", "necklace", 0xfdfbf7, 60, "📿"], ["Gold Heart Necklace", "necklace", 0xf7d060, 70, "💛"], ["Sparkly Tiara", "tiara", 0xe8ebf0, 90, "👑"]
    ].forEach(([name, kind, hex, price, icon], i) => {
      CATALOG["jewel" + i] = { id: "jewel" + i, cat: "jewel", kind, name, hex, price, icon, gift: true };
    });
    // A silly prize from the Spin Wheel - not for sale anywhere, only won
    CATALOG.partyhat = { id: "partyhat", cat: "jewel", kind: "tiara", name: "Party Hat", hex: 0xff6fa8, price: 0, icon: "🎉", gift: true };
    const closet = Profile.closet;
    const worn = Profile.worn;
    function wearSlot(item) {
      return item.cat === "jewel" ? item.kind : item.cat;
    }
    function applyMargotOutfit() {
      const pick = (slot) => (worn[slot] && closet[worn[slot]] ? CATALOG[worn[slot]] : null);
      const dress = pick("dress"), top = pick("top"), bottom = pick("bottom"), shoes = pick("shoes");
      const o = { top: 0xf8f6f3, skirt: 0xf8f6f3, trousers: null, dress: false, shoes: shoes ? shoes.hex : null };
      if (dress) {
        o.top = dress.hex;
        o.skirt = dress.hex;
        o.dress = true;
      } else {
        if (top) o.top = top.hex;
        if (bottom && bottom.trousers) {
          o.skirt = null;
          o.trousers = bottom.hex;
        } else if (bottom) o.skirt = bottom.hex;
      }
      margotDoll.setOutfit(o);
      const acc = [];
      ["bag", "bracelet", "earrings", "necklace", "tiara"].forEach((slot) => {
        const it = pick(slot);
        if (it) acc.push({ kind: it.kind, hex: it.hex });
      });
      margotDoll.setAccessories(acc);
    }
    function addCloset(id, wear) {
      closet[id] = (closet[id] || 0) + 1;
      if (wear) toggleWear(id, true);
      renderBag();
    }
    function toggleWear(id, forceOn) {
      const item = CATALOG[id];
      const slot = wearSlot(item);
      if (worn[slot] === id && !forceOn) delete worn[slot];
      else {
        worn[slot] = id;
        if (slot === "dress") {
          delete worn.top;
          delete worn.bottom;
        } else if (slot === "top" || slot === "bottom") delete worn.dress;
      }
      applyMargotOutfit();
      if (wardrobeOpen) renderWardrobe();
    }
    function applyNpcWear(npc) {
      const list = (social.npcWear && social.npcWear[npc.id]) || [];
      npc.doll.setAccessories(list.filter((id) => CATALOG[id]).map((id) => ({ kind: CATALOG[id].kind, hex: CATALOG[id].hex })));
    }
    // Give a handbag or a piece of jewellery to a neighbour, who then wears it
    function giveItem(npc, id) {
      const item = CATALOG[id];
      if (!item || !item.gift || !closet[id]) return "Hm? You haven't got that.";
      closet[id]--;
      if (closet[id] <= 0) {
        delete closet[id];
        if (worn[wearSlot(item)] === id) delete worn[wearSlot(item)];
        applyMargotOutfit();
      }
      social.npcWear = social.npcWear || {};
      const list = (social.npcWear[npc.id] || []).filter((other) => CATALOG[other] && CATALOG[other].kind !== item.kind);
      list.push(id);
      social.npcWear[npc.id] = list;
      applyNpcWear(npc);
      social.friends[npc.id] = (social.friends[npc.id] || 0) + 1;
      spawnHeart(npc.group.position.x, npc.group.position.y + 4.2 * npc.size, npc.group.position.z);
      renderBag();
      const what = item.name.toLowerCase();
      if (npc === stella) return "A " + what + ". Hm. It's... acceptable. I'll wear it. Briefly.";
      if (npc === megan) return "A " + what + "?! Margot, you have the BEST taste. I'm never taking it off!";
      return "A " + what + " for me? I love it! I'm putting it on right now.";
    }

    // ---- Wardrobe screen ----
    let wardrobeOpen = false;
    let wardTab = "top";
    const wardrobeEl = document.getElementById("wardrobe");
    const wardTabsEl = document.getElementById("wardTabs");
    const wardItemsEl = document.getElementById("wardItems");
    const wardHintEl = document.getElementById("wardHint");
    function renderWardrobe() {
      wardTabsEl.textContent = "";
      Object.keys(CAT_INFO).forEach((cat) => {
        const c = document.createElement("div");
        c.className = "chip" + (cat === wardTab ? " selected" : "");
        c.textContent = CAT_INFO[cat].icon + " " + CAT_INFO[cat].label;
        c.addEventListener("click", () => {
          wardTab = cat;
          renderWardrobe();
        });
        wardTabsEl.appendChild(c);
      });
      wardItemsEl.textContent = "";
      const ids = Object.keys(closet).filter((id) => CATALOG[id] && CATALOG[id].cat === wardTab);
      ids.forEach((id) => {
        const item = CATALOG[id];
        const on = worn[wearSlot(item)] === id;
        const row = document.createElement("div");
        row.className = "shopRow" + (on ? " wearing" : "");
        const sw = document.createElement("span");
        sw.className = "swatch";
        sw.style.background = "#" + item.hex.toString(16).padStart(6, "0");
        const nm = document.createElement("span");
        nm.textContent = item.name + (closet[id] > 1 ? " x" + closet[id] : "");
        const st = document.createElement("span");
        st.className = "price";
        st.textContent = on ? "wearing" : "wear";
        row.appendChild(sw);
        row.appendChild(nm);
        row.appendChild(st);
        row.addEventListener("click", () => toggleWear(id));
        wardItemsEl.appendChild(row);
      });
      wardHintEl.textContent = ids.length
        ? "Click to put on or take off. Press Esc or the Wardrobe button to close."
        : "Nothing here yet. " + (wardTab === "jewel" ? "Pandota sells jewellery." : "Primarny sells these.");
    }
    function toggleWardrobe(force, tab) {
      wardrobeOpen = force === undefined ? !wardrobeOpen : force;
      if (tab) wardTab = tab;
      if (wardrobeOpen && (driving || sitting)) {
        wardrobeOpen = false;
        toast("Stand up first to change your outfit");
      }
      wardrobeEl.style.display = wardrobeOpen ? "block" : "none";
      if (wardrobeOpen) {
        toggleBag(false);
        toggleDecor(false);
        renderWardrobe();
      }
    }
    document.getElementById("wardrobeBtn").addEventListener("click", () => toggleWardrobe());

    // ==================================================================
    // Furniture you can place at home
    // ==================================================================
    const FURN = {
      lamp: { name: "Lampshade Floor Lamp", icon: "💡", price: 60, lamp: true },
      nightlight: { name: "Glow Mushroom Light", icon: "🍄", price: 45, lamp: true },
      table: { name: "Table", icon: "🪑", price: 80 },
      chair: { name: "Chair", icon: "🪑", price: 40 },
      sofa: { name: "Pink Sofa", icon: "🛋️", price: 150 },
      rug: { name: "Fluffy Rug", icon: "🟣", price: 50 },
      plant: { name: "Pot Plant", icon: "🪴", price: 30 },
      bookshelf: { name: "Bookshelf", icon: "📚", price: 90 },
      tv: { name: "Big TV", icon: "📺", price: 200 },
      beanbag: { name: "Beanbag", icon: "🫘", price: 55 }
    };
    function makeFurniture(id) {
      const g = new THREE.Group();
      const add = (geo, mat, x, y, z) => {
        const m = new THREE.Mesh(geo, mat);
        m.position.set(x, y, z);
        m.castShadow = true;
        g.add(m);
        return m;
      };
      const box = (w, h, d, c, x, y, z) => add(new THREE.BoxGeometry(w, h, d), typeof c === "number" ? M(c) : c, x, y, z);
      const cyl = (rt, rb, h, c, x, y, z) => add(new THREE.CylinderGeometry(rt, rb, h, 20), typeof c === "number" ? M(c) : c, x, y, z);
      if (id === "lamp") {
        cyl(0.4, 0.45, 0.1, 0xe8ebf0, 0, 0.05, 0);
        cyl(0.05, 0.05, 2.6, 0xe8ebf0, 0, 1.35, 0);
        const shadeMat = new THREE.MeshStandardMaterial({ color: 0xffe9c9, emissive: 0xffc878, emissiveIntensity: 0, side: THREE.DoubleSide, roughness: 0.8 });
        add(new THREE.CylinderGeometry(0.42, 0.72, 0.75, 20, 1, true), shadeMat, 0, 2.85, 0);
        g.userData.shade = shadeMat;
        g.userData.lightY = 2.7;
      } else if (id === "nightlight") {
        cyl(0.22, 0.28, 0.6, 0xfff3e0, 0, 0.3, 0);
        const capMat = new THREE.MeshStandardMaterial({ color: 0xff8fa8, emissive: 0xff6f91, emissiveIntensity: 0, roughness: 0.6 });
        const cap = add(new THREE.SphereGeometry(0.6, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2), capMat, 0, 0.6, 0);
        cap.scale.y = 0.8;
        g.userData.shade = capMat;
        g.userData.lightY = 1.2;
      } else if (id === "table") {
        box(2.4, 0.12, 1.5, 0xfdfbf7, 0, 1.3, 0);
        [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sz]) => box(0.14, 1.25, 0.14, 0xe8b9d0, sx * 1.05, 0.62, sz * 0.6));
      } else if (id === "chair") {
        box(0.95, 0.12, 0.95, 0xff8fc0, 0, 0.95, 0);
        box(0.95, 1.1, 0.12, 0xff8fc0, 0, 1.55, -0.42);
        [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sz]) => box(0.1, 0.9, 0.1, 0xfdfbf7, sx * 0.4, 0.45, sz * 0.4));
      } else if (id === "sofa") {
        box(3.6, 0.7, 1.4, 0xf06aa0, 0, 0.5, 0);
        box(3.6, 1.2, 0.35, 0xf06aa0, 0, 1.0, -0.55);
        box(0.35, 1.0, 1.4, 0xd65a8a, -1.65, 0.75, 0);
        box(0.35, 1.0, 1.4, 0xd65a8a, 1.65, 0.75, 0);
      } else if (id === "rug") {
        cyl(1.9, 1.9, 0.05, 0xc9a8f0, 0, 0.03, 0).castShadow = false;
        cyl(1.3, 1.3, 0.06, 0xffe3f1, 0, 0.035, 0).castShadow = false;
      } else if (id === "plant") {
        cyl(0.4, 0.3, 0.6, 0xc98a4b, 0, 0.3, 0);
        [[0, 1.2, 0, 0.55], [0.3, 0.9, 0.1, 0.4], [-0.3, 0.95, -0.1, 0.42]].forEach(([x, y, z, r]) => add(new THREE.SphereGeometry(r, 12, 10), bushMat, x, y, z));
      } else if (id === "bookshelf") {
        box(2.2, 3.2, 0.5, 0xfdfbf7, 0, 1.6, 0);
        [0.5, 1.4, 2.3].forEach((y, r) => {
          for (let i = 0; i < 7; i++) box(0.2, 0.62, 0.36, PALETTE[(i * 3 + r * 5) % 20][1], -0.78 + i * 0.26, y + 0.3, 0.1);
        });
      } else if (id === "tv") {
        box(2.6, 0.7, 0.8, 0xfdfbf7, 0, 0.35, 0);
        box(2.8, 1.6, 0.12, darkScreen, 0, 1.6, 0);
      } else if (id === "beanbag") {
        const m = add(new THREE.SphereGeometry(0.95, 16, 12), M(0x2aa6a6, 0.9), 0, 0.55, 0);
        m.scale.y = 0.62;
      }
      return g;
    }
    // Display models in the H&B shop
    [["sofa", -4.5, 6], ["lamp", -6.5, 3], ["table", 4.5, 6], ["chair", 6.6, 6.2], ["plant", 6.5, 2.6], ["beanbag", 0, 5], ["nightlight", 2, 3]].forEach(([id, lx, lz]) => {
      const m = makeFurniture(id);
      m.position.set(hbShop.X + lx, 0.2, hbShop.zf(lz));
      m.rotation.y = lx > 0 ? -0.6 : 0.6;
      scene.add(m);
    });

    const homeInv = {};
    const placed = [];
    let placing = null;
    const lampLights = [0, 1].map(() => {
      const l = new THREE.PointLight(0xffd9a0, 0, 16, 1.4);
      scene.add(l);
      return l;
    });
    function inMyHouse(x, z) {
      return x > -17.5 && x < 9.5 && z > -21.5 && z < 5.5;
    }
    function placeFurniture(id, x, z, rot, on) {
      const obj = makeFurniture(id);
      obj.position.set(x, 0.2, z);
      obj.rotation.y = rot;
      scene.add(obj);
      const p = { id, x, z, rot, on: !!on, obj };
      placed.push(p);
      refreshLamps();
      return p;
    }
    function refreshLamps() {
      const lit = placed.filter((p) => FURN[p.id].lamp);
      lit.forEach((p) => (p.obj.userData.shade.emissiveIntensity = p.on ? 1.3 : 0));
      const near = lit.filter((p) => p.on).sort((a, b) =>
        Math.hypot(a.x - player.position.x, a.z - player.position.z) - Math.hypot(b.x - player.position.x, b.z - player.position.z));
      lampLights.forEach((l, i) => {
        if (near[i]) {
          l.position.set(near[i].x, 0.2 + near[i].obj.userData.lightY, near[i].z);
          l.intensity = 0.75;
        } else l.intensity = 0;
      });
    }
    const decorPanel = document.getElementById("decorPanel");
    const decorItemsEl = document.getElementById("decorItems");
    const decorHintEl = document.getElementById("decorHint");
    let decorOpen = false;
    function renderDecor() {
      if (!decorOpen) return;
      decorItemsEl.textContent = "";
      const row = (icon, name, right, fn) => {
        const r = document.createElement("div");
        r.className = "shopRow";
        const ic = document.createElement("span");
        ic.className = "icon";
        ic.textContent = icon;
        const nm = document.createElement("span");
        nm.textContent = name;
        const pr = document.createElement("span");
        pr.className = "price";
        pr.textContent = right;
        r.appendChild(ic);
        r.appendChild(nm);
        r.appendChild(pr);
        r.addEventListener("click", fn);
        decorItemsEl.appendChild(r);
      };
      const ids = Object.keys(homeInv);
      ids.forEach((id) => row(FURN[id].icon, FURN[id].name, "x" + homeInv[id], () => startPlacing(id)));
      row("↩️", "Pick up the nearest item", "", pickUpNearest);
      decorHintEl.textContent = ids.length
        ? "Click an item, walk to where you want it in Margot's house, then press E. R turns it, Esc cancels."
        : "Nothing to place yet. H&B at the end of the street sells furniture.";
    }
    function toggleDecor(force) {
      decorOpen = force === undefined ? !decorOpen : force;
      decorPanel.style.display = decorOpen ? "block" : "none";
      if (decorOpen) {
        toggleBag(false);
        if (wardrobeOpen) toggleWardrobe(false);
      }
      renderDecor();
    }
    document.getElementById("decorBtn").addEventListener("click", () => toggleDecor());
    function startPlacing(id) {
      cancelPlacing();
      if (!homeInv[id]) return;
      if (!inMyHouse(player.position.x, player.position.z)) {
        toast("Go inside Margot's house to place furniture");
        return;
      }
      const obj = makeFurniture(id);
      scene.add(obj);
      placing = { id, obj, rot: 0 };
      toggleDecor(false);
    }
    function cancelPlacing() {
      if (!placing) return;
      scene.remove(placing.obj);
      placing = null;
    }
    function confirmPlacing() {
      const x = placing.obj.position.x, z = placing.obj.position.z;
      if (!inMyHouse(x, z)) {
        toast("That spot is outside Margot's house");
        return;
      }
      const id = placing.id;
      const rot = placing.obj.rotation.y;
      cancelPlacing();
      homeInv[id]--;
      if (homeInv[id] <= 0) delete homeInv[id];
      placeFurniture(id, x, z, rot, FURN[id].lamp);
      toast(FURN[id].name + " placed" + (FURN[id].lamp ? ". Press E next to it to switch it on or off" : ""));
    }
    function pickUpNearest() {
      let best = -1, bd = 4.5;
      placed.forEach((p, i) => {
        const d = Math.hypot(p.x - player.position.x, p.z - player.position.z);
        if (d < bd) {
          bd = d;
          best = i;
        }
      });
      if (best < 0) {
        toast("Stand next to something you placed first");
        return;
      }
      const p = placed.splice(best, 1)[0];
      scene.remove(p.obj);
      homeInv[p.id] = (homeInv[p.id] || 0) + 1;
      refreshLamps();
      renderDecor();
      toast(FURN[p.id].name + " picked up");
    }

    // ==================================================================
    // Concert (microphone) and dance mini-games
    // ==================================================================
    const gameBar = document.getElementById("gameBar");
    const gbLabel = document.getElementById("gbLabel");
    const gbFill = document.getElementById("gbFill");
    const gbZone = document.getElementById("gbZone");
    const gbMarker = document.getElementById("gbMarker");
    let mic = null;
    function openMic() {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return Promise.resolve(false);
      return navigator.mediaDevices.getUserMedia({ audio: true }).then((stream) => {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        const ctx = new Ctx();
        const an = ctx.createAnalyser();
        an.fftSize = 512;
        ctx.createMediaStreamSource(stream).connect(an);
        mic = { ctx, an, stream, data: new Uint8Array(an.fftSize) };
        return true;
      }).catch(() => false);
    }
    function closeMic() {
      if (!mic) return;
      mic.stream.getTracks().forEach((tr) => tr.stop());
      mic.ctx.close();
      mic = null;
    }
    function micLevel() {
      mic.an.getByteTimeDomainData(mic.data);
      let s = 0;
      for (let i = 0; i < mic.data.length; i++) {
        const v = (mic.data[i] - 128) / 128;
        s += v * v;
      }
      return Math.min(1, Math.sqrt(s / mic.data.length) * 4.5);
    }
    let gig = null;
    let crowdLevel = 0;
    function startGig() {
      gig = { t: 0, dur: 30, sum: 0, level: 0, tap: 0, micOn: false, cheer: 0 };
      gameBar.style.display = "block";
      gbZone.style.display = "none";
      gbMarker.style.display = "none";
      gbFill.style.display = "block";
      toast("Sing into your microphone! The louder you are, the more the crowd loves it");
      openMic().then((ok) => {
        if (!gig) {
          closeMic();
          return;
        }
        gig.micOn = ok;
        if (!ok) toast("No microphone found, so tap Space (or A) to sing instead!");
      });
    }
    function gigTap() {
      if (gig && !gig.micOn) gig.tap = Math.min(1, gig.tap + 0.22);
    }
    function updateGig(dt) {
      const raw = gig.micOn && mic ? micLevel() : gig.tap;
      gig.tap = Math.max(0, gig.tap - dt * 0.9);
      gig.level += (raw - gig.level) * Math.min(1, dt * 8);
      gig.sum += gig.level * dt;
      gig.t += dt;
      gbFill.style.width = Math.round(gig.level * 100) + "%";
      gbLabel.textContent = "On stage! " + Math.max(0, Math.ceil(gig.dur - gig.t)) + "s left · " +
        (gig.micOn ? "sing into your microphone" : "tap Space to sing") + " · loudness";
      player.position.set(MIC_SPOT.x, 0.9, MIC_SPOT.z);
      player.rotation.y = Math.PI + Math.sin(gig.t * 3) * 0.25;
      velocity.y = 0;
      onGround = true;
      gig.cheer -= dt;
      if (gig.level > 0.55 && gig.cheer <= 0) {
        const f = fans[Math.floor(Math.random() * FAN_COUNT)];
        spawnHeart(f.x, 3.2, f.z);
        gig.cheer = 0.25;
      }
      if (gig.t >= gig.dur) {
        const avg = Math.min(1, (gig.sum / gig.dur) * 1.6);
        const pay = 200 + Math.round(avg * 100);
        coins += pay;
        social.gigDay = dayCount;
        gig = null;
        storyEvent("gig");
        closeMic();
        gameBar.style.display = "none";
        renderHotbar();
        margotSay("Thank you, everybody! Best crowd ever!", 5);
        toast("Gig finished! You earned " + pay + " Girlblox (200 + " + (pay - 200) + " loudness bonus)");
      }
    }

    let dance = null;
    function startDance() {
      dance = { round: 0, rounds: 10, pos: 0, dir: 1, speed: 0.9, score: 0, msg: "Press Space when the line is in the green!", flash: 0 };
      gameBar.style.display = "block";
      gbZone.style.display = "block";
      gbMarker.style.display = "block";
      gbFill.style.display = "none";
    }
    function danceHit() {
      if (!dance || dance.done) return;
      const d = Math.abs(dance.pos - 0.5);
      const pts = d < 0.04 ? 100 : d < 0.1 ? 70 : d < 0.18 ? 30 : 0;
      dance.score += pts;
      dance.msg = pts === 100 ? "PERFECT! +100" : pts === 70 ? "Great! +70" : pts === 30 ? "Okay. +30" : "Missed!";
      dance.round++;
      dance.speed *= 1.09;
      if (dance.round >= dance.rounds) {
        const won = dance.score >= 600;
        if (won) coins += 50;
        social.danceBest = Math.max(social.danceBest || 0, dance.score);
        renderHotbar();
        toast("Dance score " + dance.score + " / 1000" + (won ? ". High score! You win 50 Girlblox" : ". Get 600 or more to win 50 Girlblox"));
        if (won) spawnHeart(player.position.x, player.position.y + 4, player.position.z);
        dance.done = 1.2;
        storyEvent("dance");
      }
    }
    function updateDance(dt) {
      if (dance.done) {
        dance.done -= dt;
        if (dance.done <= 0) {
          dance = null;
          gameBar.style.display = "none";
        }
        return;
      }
      dance.pos += dance.dir * dance.speed * dt;
      if (dance.pos > 1) { dance.pos = 1; dance.dir = -1; }
      if (dance.pos < 0) { dance.pos = 0; dance.dir = 1; }
      gbMarker.style.left = (dance.pos * 100) + "%";
      gbLabel.textContent = "Beat " + Math.min(dance.rounds, dance.round + 1) + " of " + dance.rounds + " · Score " + dance.score + " · " + dance.msg;
      player.position.set(DANCE_SPOT.x, 0.2 + Math.abs(Math.sin(dogTime * 7)) * 0.35, DANCE_SPOT.z);
      player.rotation.y += dt * 2.6;
      velocity.y = 0;
      onGround = true;
    }

    // ==================================================================
    // What E / X acts on: the closest thing, relative to its reach
    // ==================================================================
    function interactTarget() {
      if (quiz) return { type: "quiz" };
      if (scooting) return { type: "scootoff" };
      if (shopOpen) return { type: "shop-pick" };
      if (placing) return { type: "place" };
      if (gig || dance || wardrobeOpen || sleeping) return null;
      if (driving) return { type: "exit" };
      if (flying) return { type: "exitplane" };
      if (sitting) return { type: "stand" };
      const P = player.position;
      const d2 = (x, z) => Math.hypot(P.x - x, P.z - z);
      let best = null;
      let bestScore = 1;
      const consider = (target, dist, reach) => {
        const s = dist / reach;
        if (s < bestScore) {
          bestScore = s;
          best = target;
        }
      };
      consider({ type: "door" }, d2(0, 6), 4.2);
      consider({ type: "car" }, d2(car.position.x, car.position.z), 6.5);
      consider({ type: "bed" }, d2(-6.2, -7.2), 3.4);
      if (P.z < -10.5) CABINETS.forEach((c) => consider({ type: "cabinet", cab: c }, d2(c.frontX, c.frontZ), 4.2));
      for (let i = 0; i < SHOP_SPOTS.length; i++) {
        consider({ type: "shop", spot: SHOP_SPOTS[i] }, d2(SHOP_SPOTS[i].x, SHOP_SPOTS[i].z), 3.2);
      }
      for (let i = 0; i < npcs.length; i++) {
        if (!npcs[i].counter || npcs[i].goal === "inside" || npcs[i].goal === "cell") consider({ type: "talk", npc: npcs[i] }, d2(npcs[i].group.position.x, npcs[i].group.position.z), npcs[i].following ? 3.4 : 4.6);
      }
      for (let i = 0; i < seats.length; i++) {
        consider({ type: "sit", seat: seats[i] }, d2(seats[i].x, seats[i].z), 2.3);
      }
      for (let i = 0; i < lightSwitches.length; i++) {
        consider({ type: "lightswitch", sw: lightSwitches[i] }, d2(lightSwitches[i].x, lightSwitches[i].z), 2.2);
      }
      for (let i = 0; i < bounceBeds.length; i++) {
        consider({ type: "bounce", bed: bounceBeds[i] }, d2(bounceBeds[i].x, bounceBeds[i].z), 2.6);
      }
      for (let i = 0; i < placed.length; i++) {
        if (FURN[placed[i].id].lamp) consider({ type: "lamp", item: placed[i] }, d2(placed[i].x, placed[i].z), 2.6);
      }
      consider({ type: "dance" }, d2(DANCE_SPOT.x, DANCE_SPOT.z), 2.4);
      consider({ type: "gig" }, d2(MIC_SPOT.x, MIC_SPOT.z), 3.0);
      if (P.z < hall.zf(0)) consider({ type: "hall" }, d2(HALL_X, hall.zf(-1.5)), 4.5);
      considerSchool(consider, d2, P);
      considerJail(consider, d2, P);
      considerExtras(consider, d2, P);
      if (!best && dogDistance() < 3.8) best = { type: "dog" };
      return best;
    }

    function interact() {
      if (trade) {
        if (usingPad) tradePress();
        return;
      }
      if (cabinetOpen) {
        if (usingPad) cabinetPress();
        else closeCabinet();
        return;
      }
      if (arcadeOpen) {
        closeArcade();
        return;
      }
      if (talkingTo && usingPad && !shopOpen) {
        if (chipList[chipSel]) useChip(chipList[chipSel]);
        return;
      }
      const target = interactTarget();
      if (!target) return;
      if (target.type === "shop-pick") shopAction(shopSel);
      else if (target.type === "place") confirmPlacing();
      else if (target.type === "exit") exitCar();
      else if (target.type === "exitplane") exitPlane();
      else if (target.type === "plane") enterPlane();
      else if (target.type === "stand") standUp();
      else if (target.type === "door") toggleDoor();
      else if (target.type === "car") enterCar();
      else if (target.type === "bed") sleepInBed();
      else if (target.type === "cabinet") openCabinet(target.cab);
      else if (target.type === "scootoff") stopScooter();
      else if (target.type === "scooter") startScooter();
      else if (target.type === "arcade") openArcade("arcade/penny-falls.html", "Penny Falls", ARCADE_MACHINE);
      else if (target.type === "clawmachine") openArcade("arcade/seaside-claw-machine.html", "Seaside Claw Machine", CLAW_MACHINE);
      else if (target.type === "spinwheel") spinWheelInteract();
      else if (target.type === "parcel") openParcel();
      else if (target.type === "cuddles") askAutograph();
      else if (target.type === "courier") say("courier", courier.group, 4.6, "Delivery Man", COURIER_LINES[Math.floor(Math.random() * COURIER_LINES.length)], 3);
      else if (target.type === "jailbunk") jailSleep();
      else if (target.type === "jailfine") {
        const said = jailPayFine();
        if (margotJailed()) npcSay(fatDaddy, said, 5);
      } else if (target.type === "jailbail") {
        const said = jailBail();
        if (said && jailPrisoner()) npcSay(fatDaddy, said, 5);
      }
      else if (target.type === "shop") {
        if (target.spot.kind === "cafe" && !cafeServing()) toast(cafeClosedText(), 3000);
        else openShop(target.spot.kind, [target.spot.x, target.spot.z]);
      }
      else if (target.type === "talk") startConvo(target.npc);
      else if (target.type === "sit") sitting = target.seat;
      else if (target.type === "lightswitch") {
        target.sw.on = !target.sw.on;
        target.sw.light.intensity = target.sw.on ? target.sw.onIntensity : 0;
      } else if (target.type === "bounce") {
        velocity.y = 16;
        onGround = false;
      } else if (target.type === "lamp") {
        target.item.on = !target.item.on;
        refreshLamps();
      } else if (target.type === "dance") startDance();
      else if (target.type === "gig") {
        if (!isConcertDay()) toast("The stage is closed today");
        else if (storyShowcaseReady()) startShowcase();
        else if (social.gigDay === dayCount && !storyNeedsHallRehearsal()) toast("You have already played today's gig. Come back tomorrow!");
        else startGig();
      } else if (target.type === "dog") petDog();
      else if (target.type === "quiz") {
        if (usingPad) quizAnswer(quiz.sel);
      } else if (target.type === "lesson") startQuiz();
      else if (target.type === "schooldoor") toast(schoolPrompt("schooldoor"), 3500);
    }

    function promptFor(target) {
      if (gig || dance || trade || cabinetOpen || arcadeOpen) return "";
      if (!target) return "";
      if (talkingTo && !shopOpen && target.type !== "place") {
        return usingPad ? "D-Pad Left / Right to choose · X to say it · B to leave" : "";
      }
      const key = usingPad ? "X" : "E";
      switch (target.type) {
        case "shop-pick": return "";
        case "place": return "Press " + key + " to put it here · R to turn · Esc to cancel";
        case "exit": return usingPad ? "Press A to Hop Out" : "Press Space to Hop Out";
        case "exitplane": return usingPad ? "Press A to Land" : "Press Space to Land · L for Autoland";
        case "plane": return "Press " + key + " to Fly the Plane";
        case "stand": return usingPad ? "Press A to Stand Up" : "Press Space to Stand Up";
        case "door": return usingPad ? "Press X to " + (doorOpen ? "Close" : "Open") : "Press E or Click Door to " + (doorOpen ? "Close" : "Open");
        case "car": return "Press " + key + " to Drive";
        case "cabinet": return "Press " + key + " to open your display cabinet (" + target.cab.items.length + " on show)";
        case "bed": return isBedtime() ? "Press " + key + " to Sleep until Morning" : "Margot's bed: you can sleep here at night";
        case "shop": return target.spot.kind === "cafe" && !cafeServing() ? cafeClosedText() : "Press " + key + " to " + target.spot.label;
        case "talk": return "Press " + key + " to Chat with " + target.npc.name;
        case "sit": return "Press " + key + " to Sit";
        case "lightswitch": return "Press " + key + " to switch the light " + (target.sw.on ? "off" : "on");
        case "bounce": return "Press " + key + " to bounce on the bed!";
        case "lamp": return "Press " + key + " to switch the light " + (target.item.on ? "off" : "on");
        case "dance": return "Press " + key + " to Dance (best score " + (social.danceBest || 0) + ")";
        case "quiz": return "";
        case "lesson": return schoolPrompt("lesson", key);
        case "jailbunk": case "jailfine": case "jailbail": return jailPrompt(target.type, key);
        case "scootoff": return "Press " + key + " to hop off your scooter";
        case "parcel": case "scooter": case "cuddles": case "courier": case "arcade": case "clawmachine": case "spinwheel": return extrasPrompt(target.type, key);
        case "schooldoor": return schoolPrompt("schooldoor", key);
        case "gig": return !isConcertDay() ? "The stage is closed today"
          : storyGigPrompt(key) ? storyGigPrompt(key)
          : social.gigDay === dayCount ? "Today's gig is done. Next concert: tomorrow" : "Press " + key + " to Perform your Concert";
        case "hall": return isConcertDay() ? "Concert Hall: open every day. Go in and step up to the microphone"
          : "Concert Hall: closed today";
        case "dog": return usingPad ? "Press X to Pet Winnie" : "Press E or Click to Pet Winnie";
      }
      return "";
    }

    let lampTick = 0;
    function updateLife(dt) {
      updateFollowers(dt);
      updateDialogue(dt);
      updateWilfred(dt);
      updateNeighbourLife(dt);
      updateSchool(dt);
      updateStory(dt);
      updateJail(dt);
      updateExtras(dt);
      updateTownEvents(dt);
      updateObby(dt);
      updateWorldCoins(dt);
      updateSpinWheel(dt);
      if (trade && talkingTo !== trade.npc) closeTrade();
      if (cabinetOpen && Math.hypot(player.position.x - cabCur.x, player.position.z - cabCur.z) > 8) closeCabinet();
      if (arcadeOpen && Math.hypot(player.position.x - arcadeOpenPos.x, player.position.z - arcadeOpenPos.z) > 8) closeArcade();
      updateWildlife(dt);
      updateSpooky(dt);
      if (gig) updateGig(dt);
      if (dance) updateDance(dt);
      // The crowd bounces along with how loud you are
      const inHall = player.position.x > HALL_X - 19 && player.position.x < HALL_X + 19 && player.position.z > 31;
      if (inHall) {
        crowdLevel += ((gig ? gig.level : 0) - crowdLevel) * Math.min(1, dt * 6);
        updateFans(crowdLevel);
      }
      // Concert hall doors (open every day)
      const locked = !isConcertDay();
      hallDoor.visible = locked;
      hallDoorCollider.active = locked && player.position.z < hall.zf(0);
      // One shared ceiling light follows you into whichever building is nearest
      let nb = null, nd = 40;
      for (let i = 0; i < buildings.length; i++) {
        const b = buildings[i];
        if (b.quiet) continue;
        const d = Math.hypot(player.position.x - b.cx, player.position.z - b.cz);
        if (d < nd) {
          nd = d;
          nb = b;
        }
      }
      if (nb) {
        roomLight.position.set(nb.cx, 5.0, nb.cz);
        if (nb.spooky) {
          // Dim, sickly green and flickering
          roomLight.color.setHex(0x9dff8a);
          roomLight.intensity = 0.32 + Math.sin(dogTime * 23) * 0.05 + (Math.sin(dogTime * 2.7) > 0.93 ? -0.25 : 0);
        } else {
          roomLight.color.setHex(0xfff0f5);
          roomLight.intensity = interiorLights[0].intensity * 1.15;
        }
      } else roomLight.intensity = 0;
      // Furniture you are carrying floats in front of you
      if (placing) {
        const a = player.rotation.y;
        placing.obj.position.set(player.position.x + Math.sin(a) * 2.6, 0.2, player.position.z + Math.cos(a) * 2.6);
        placing.obj.rotation.y = a + Math.PI + placing.rot;
      }
      lampTick += dt;
      if (lampTick > 0.5) {
        lampTick = 0;
        if (placed.length) refreshLamps();
      }
    }

    function updateWorld(dt) {
      updateLife(dt);
      if (!sleeping) advanceTime((dt / DAY_SECONDS) * 24);
      applyTime();
      updateClouds(dt);
      paneMat.emissiveIntensity = isNight ? 0.9 : 0;

      if (sitting) {
        player.position.set(sitting.x, sitting.y, sitting.z);
        player.rotation.y = sitting.heading;
        velocity.y = 0;
        onGround = true;
      }
      if (eatTimer > 0) eatTimer -= dt;
      if (speedBoost > 0) speedBoost -= dt;
      if (shopOpen && Math.hypot(player.position.x - shopDef.at[0], player.position.z - shopDef.at[1]) > 5.5) closeShop();
      if (talkingTo && Math.hypot(player.position.x - talkingTo.group.position.x, player.position.z - talkingTo.group.position.z) > 11) endConvo();
      // Old chat lines fade away once the conversation is over
      if (!talkingTo && chatLines.length) {
        let changed = false;
        for (let i = chatLines.length - 1; i >= 0; i--) {
          chatLines[i].ttl -= dt;
          if (chatLines[i].ttl <= 0) {
            chatLines.splice(i, 1);
            changed = true;
          }
        }
        if (changed) renderLog();
      }
      autosaveTimer += dt;
      if (autosaveTimer > 30) {
        autosaveTimer = 0;
        saveGame(true);
      }

      // Neighbours turn to look at you when you are close
      for (let i = 0; i < npcs.length; i++) {
        if (npcs[i].following || npcs[i].walking || npcs[i].seated || npcs[i].onStage) continue;
        const g = npcs[i].group;
        const dx = player.position.x - g.position.x;
        const dz = player.position.z - g.position.z;
        const want = dx * dx + dz * dz < 144 ? Math.atan2(dx, dz) : npcs[i].baseYaw;
        let diff = want - g.rotation.y;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        g.rotation.y += diff * Math.min(1, dt * 4);
      }
      updateBubbles(dt);
      updateVoiceUI();
    }

    // Controller support (Roblox default gamepad layout)
    // Left stick: move, Right stick: camera, A: jump, R3: camera zoom,
    // X: interact, Start: menu
    let usingPad = false;
    const pad = { moveX: 0, moveY: 0, lookX: 0, lookY: 0, jump: false, throttle: 0 };
    const padPrev = [];
    const padStatusEl = document.getElementById("padStatus");
    const PAD_DEADZONE = 0.2;

    function stickAxis(v) {
      const a = Math.abs(v || 0);
      if (a < PAD_DEADZONE) return 0;
      return Math.sign(v) * Math.min(1, (a - PAD_DEADZONE) / (1 - PAD_DEADZONE));
    }

    function nearFrontDoor() {
      return player.position.distanceTo(new THREE.Vector3(0, player.position.y, 6)) < 4.2;
    }

    function pollGamepad() {
      pad.moveX = pad.moveY = pad.lookX = pad.lookY = 0;
      pad.jump = false;
      pad.throttle = 0;
      const list = navigator.getGamepads ? navigator.getGamepads() : [];
      let gp = null;
      for (let i = 0; i < list.length; i++) {
        if (list[i] && list[i].connected) {
          if (!gp || (gp.mapping !== "standard" && list[i].mapping === "standard")) gp = list[i];
        }
      }
      padStatusEl.textContent = gp ? "(connected)" : "(not connected)";
      if (!gp) {
        padPrev.length = 0;
        return;
      }

      pad.moveX = stickAxis(gp.axes[0]);
      pad.moveY = stickAxis(gp.axes[1]);
      pad.lookX = stickAxis(gp.axes[2]);
      pad.lookY = stickAxis(gp.axes[3]);

      const down = (i) => !!(gp.buttons[i] && gp.buttons[i].pressed);
      const pressed = (i) => down(i) && !padPrev[i];
      if (paused) {
        if (pressed(9) || pressed(1)) setPaused(false);
        for (let i = 0; i < gp.buttons.length; i++) padPrev[i] = down(i);
        return;
      }

      pad.jump = down(0); // A
      // RT accelerate, LT brake / reverse (Roblox vehicle layout)
      const trig = (i) => (gp.buttons[i] ? gp.buttons[i].value || (gp.buttons[i].pressed ? 1 : 0) : 0);
      pad.throttle = trig(7) - trig(6);
      if (pressed(0) && driving) exitCar();
      if (pressed(0) && sitting) standUp();
      if (pressed(0)) {
        if (dance) danceHit();
        gigTap();
      }
      if (pressed(4)) selectSlot(-1);  // LB
      if (pressed(5)) selectSlot(1);   // RB
      if (pressed(7) && !driving) useSlot(selectedSlot); // RT
      if (quiz) {                      // in a school lesson the D-pad picks an answer and B leaves
        if (pressed(13) || pressed(15)) quizMove(1);
        if (pressed(12) || pressed(14)) quizMove(-1);
        if (pressed(1)) closeQuiz();
      }
      if (trade) {                     // in the Swap Shop the D-pad moves round the table and B finishes
        if (pressed(13)) tradeMove(1);
        if (pressed(12)) tradeMove(-1);
        if (pressed(14) || pressed(15)) tradeMove(0, true);
        if (pressed(1)) closeTrade();
      } else if (cabinetOpen) {
        if (pressed(13)) cabinetMove(1);
        if (pressed(12)) cabinetMove(-1);
        if (pressed(14) || pressed(15)) cabinetMove(0, true);
        if (pressed(1)) closeCabinet();
      } else {
        if (pressed(15) && !quiz) {    // D-pad right
          if (talkingTo) chipMove(1);
          else margotSays();
        }
        if (pressed(14) && talkingTo) chipMove(-1);
        if (pressed(1) && talkingTo && !shopOpen) endConvo();
      }
      if (shopOpen) {
        if (pressed(13)) shopMove(1);
        if (pressed(1)) closeShop();
      }

      let anyButton = false;
      for (let i = 0; i < gp.buttons.length; i++) if (down(i)) anyButton = true;
      if (anyButton || pad.moveX || pad.moveY || pad.lookX || pad.lookY) usingPad = true;

      // X: interact (same as E)
      if (pressed(2)) interact();
      if (pressed(3)) petDog(); // Y
      if (pressed(10)) toggleMicTalk(); // L3: voice chat on / off

      // R3: cycle camera zoom, first person -> near -> far (as in Roblox)
      if (pressed(11)) {
        if (camDist < 1.1) camDist = 10;
        else if (camDist < 15) camDist = 20;
        else camDist = 0.4;
      }

      // Start: menu
      if (pressed(9)) setPaused(true);
      // Extras with no Roblox equivalent
      if (pressed(12) && !quiz && !trade && !cabinetOpen && !arcadeOpen) {
        if (shopOpen) shopMove(-1);
        else timeBtn.click();
      }
      if (pressed(8)) document.getElementById("resetBtn").click();

      for (let i = 0; i < gp.buttons.length; i++) padPrev[i] = down(i);
    }

    // Main Loop
    const clock = new THREE.Clock();

    function animate() {
      requestAnimationFrame(animate);
      const dt = Math.min(clock.getDelta(), 0.05);

      pollGamepad();
      if (paused) {
        renderer.render(scene, camera);
        return;
      }

      // Camera rotation: right stick, and Left/Right arrow keys (as in Roblox)
      let turn = -pad.lookX * 3.2;
      if (!driving) {
        if (keys["ArrowLeft"]) turn += 2.2;
        if (keys["ArrowRight"]) turn -= 2.2;
      }
      camYaw += turn * dt;
      // Chase camera settles behind the car while driving
      if (driving && Math.abs(carSpeed) > 2 && !isDragging && !shiftLock && !pad.lookX) {
        let diff = carHeading + Math.PI - camYaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        camYaw += diff * Math.min(1, dt * 2.5);
      }
      camPitch = Math.max(-1.1, Math.min(1.25, camPitch + pad.lookY * 2.2 * dt));

      // Door smooth swing
      const targetAngle = doorOpen ? -Math.PI * 0.52 : 0;
      doorAngle += (targetAngle - doorAngle) * Math.min(1, dt * 8);
      doorPivot.rotation.y = doorAngle;

      // Movement Input (shared/player-movement.js: same logic in every world)
      const moveLocked = driving || flying || sitting || sleeping || wardrobeOpen || gig || dance;
      const mv = SharedMovement.step(
        { keys, padMoveX: pad.moveX, padMoveY: pad.moveY },
        camYaw,
        { base: 10.5, boosted: 15.5, scooter: 21, useBoost: speedBoost > 0 || running, useScooter: scooting },
        moveLocked
      );
      const moveSpeed = mv.moveSpeed;
      let isMoving = mv.isMoving;
      let moveAmount = mv.moveAmount;
      if (isMoving) {
        player.position.x += mv.dx * dt;
        player.position.z += mv.dz * dt;
        if (!shiftLock) player.rotation.y = SharedMovement.turnToward(player.rotation.y, mv.targetYaw, dt);
      }

      if (shiftLock || camDist < 1.1) {
        player.rotation.y = camYaw + Math.PI;
      }

      // Gravity and Jump
      if ((keys["Space"] || pad.jump) && onGround && !driving && !flying && !sitting && !sleeping && !wardrobeOpen && !gig && !dance) {
        velocity.y = 11.5;
        onGround = false;
      }
      velocity.y -= 30 * dt;
      player.position.y += velocity.y * dt;

      // Ground height (step up gently inside the house)
      const groundY = groundHeight(player.position.x, player.position.z);

      if (player.position.y <= groundY) {
        player.position.y = groundY;
        velocity.y = 0;
        onGround = true;
      }

      resolveCollisions(player.position, 0.62);
      player.position.x = Math.max(BOUNDS.minX + 1, Math.min(BOUNDS.maxX - 1, player.position.x));
      player.position.z = Math.max(BOUNDS.minZ + 1, Math.min(BOUNDS.maxZ - 1, player.position.z));

      updateCar(dt);
      updatePlane(dt);
      updateDog(dt);
      updateWorld(dt);
      updateNetworking(dt, isMoving);

      // Limb animation
      if (dance) {
        const k = dogTime * 9;
        leftArm.rotation.x = -2.2 + Math.sin(k) * 0.7;
        rightArm.rotation.x = -2.2 - Math.sin(k) * 0.7;
        leftLeg.rotation.x = Math.max(0, Math.sin(k)) * -0.9;
        rightLeg.rotation.x = Math.max(0, -Math.sin(k)) * -0.9;
      } else if (gig) {
        const k = dogTime * 5;
        leftArm.rotation.x = -0.4 + Math.sin(k) * 0.3;
        rightArm.rotation.x = -2.0 - gig.level * 0.6;
        leftLeg.rotation.x = Math.sin(k) * 0.15;
        rightLeg.rotation.x = -Math.sin(k) * 0.15;
      } else if (scooting) {
        // Standing on the deck, both hands on the handlebars
        leftLeg.rotation.x = 0;
        rightLeg.rotation.x = 0.12;
        leftArm.rotation.x = -1.15;
        rightArm.rotation.x = -1.15;
      } else if (sitting) {
        leftLeg.rotation.x = -1.4;
        rightLeg.rotation.x = -1.4;
        leftArm.rotation.x = -0.35;
        rightArm.rotation.x = -0.35;
      } else if (driving) {
        leftLeg.rotation.x = -1.35;
        rightLeg.rotation.x = -1.35;
        leftArm.rotation.x = -0.95 + carSteer * 0.25;
        rightArm.rotation.x = -0.95 - carSteer * 0.25;
      } else if (!onGround) {
        leftArm.rotation.x = -2.4;
        rightArm.rotation.x = -2.4;
        leftLeg.rotation.x = 0.35;
        rightLeg.rotation.x = -0.35;
      } else if (isMoving) {
        walkPhase += dt * 11 * Math.max(0.35, moveAmount);
        const swing = Math.sin(walkPhase) * 0.75;
        leftLeg.rotation.x = swing;
        rightLeg.rotation.x = -swing;
        leftArm.rotation.x = -swing * 0.85;
        rightArm.rotation.x = swing * 0.85;
      } else {
        leftLeg.rotation.x *= 0.8;
        rightLeg.rotation.x *= 0.8;
        leftArm.rotation.x *= 0.8;
        rightArm.rotation.x *= 0.8;
      }

      if (eatTimer > 0) rightArm.rotation.x = -2.2 + Math.sin(eatTimer * 14) * 0.12;

      // First-person visibility toggle
      player.visible = camDist >= 1.1 || wardrobeOpen;

      // Camera Orbit and Wall Collision
      const pivot = new THREE.Vector3(player.position.x, player.position.y + 2.5, player.position.z);
      const offset = new THREE.Vector3(
        Math.sin(camYaw) * Math.cos(camPitch),
        Math.sin(camPitch),
        Math.cos(camYaw) * Math.cos(camPitch)
      );

      let actualDist = camDist;
      if (camDist > 0.6) {
        raycaster.set(pivot, offset);
        raycaster.far = camDist;
        const hits = raycaster.intersectObjects(cameraBlockers, false);
        if (hits.length > 0) {
          actualDist = Math.max(0.45, hits[0].distance - 0.35);
        }
      }

      camera.position.copy(pivot).addScaledVector(offset, actualDist);
      camera.lookAt(pivot);
      if (wardrobeOpen) {
        // Wardrobe view: the camera swings round to look at Margot from the front
        const a = player.rotation.y;
        const side = -2.0;
        camera.position.set(
          player.position.x + Math.sin(a) * 6.2 - Math.cos(a) * side,
          player.position.y + 2.3,
          player.position.z + Math.cos(a) * 6.2 + Math.sin(a) * side);
        camera.lookAt(player.position.x - Math.cos(a) * side, player.position.y + 1.9, player.position.z + Math.sin(a) * side);
      }

      // Door prompt and Room indicator
      const promptText = promptFor(interactTarget());
      promptEl.style.display = promptText ? "block" : "none";
      promptEl.textContent = promptText;
      speedoEl.style.display = driving ? "block" : "none";
      if (driving) speedValEl.textContent = Math.round(Math.abs(carSpeed) * 1.6);
      updateSatnav();
      updateRoomLabel(player.position);

      renderer.render(scene, camera);
    }

    window.addEventListener("resize", () => {
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight);
    });


    // ==================================================================
    // Shared engine: other players visiting this world over the network
    // ==================================================================
    const REMOTE_LOOKS = [
      { top: 0x4cf0ff, skirt: 0xffffff, expr: "grin" },
      { top: 0xffd76a, skirt: 0xffffff, expr: "beam" },
      { top: 0xb580ff, skirt: 0xffffff, expr: "cheeky" },
      { top: 0x7fe0a0, skirt: 0xffffff, expr: "shy" }
    ];
    const remoteAvatars = {}; // playerId -> { group, limbs, target:{x,y,z,yaw}, look }

    function spawnRemoteAvatar(p) {
      if (remoteAvatars[p.playerId]) return;
      const look = REMOTE_LOOKS[Object.keys(remoteAvatars).length % REMOTE_LOOKS.length];
      const group = new THREE.Group();
      group.position.set(p.x || 0, p.y || 0, p.z || 0);
      scene.add(group);
      const limbs = buildDoll(group, look);
      const tag = makeNameTag(p.name || "Visitor", "#ffffff");
      tag.position.y = 4.4;
      group.add(tag);
      remoteAvatars[p.playerId] = { group, limbs, target: { x: p.x || 0, y: p.y || 0, z: p.z || 0, yaw: p.yaw || 0 }, walk: 0 };
      toast((p.name || "Someone") + " has joined " + (window.WORLD_ID || "the world") + "!", 3200);
    }

    function updateRemoteAvatarMesh(p) {
      const r = remoteAvatars[p.playerId];
      if (!r) return;
      if (typeof p.x === "number") r.target.x = p.x;
      if (typeof p.y === "number") r.target.y = p.y;
      if (typeof p.z === "number") r.target.z = p.z;
      if (typeof p.yaw === "number") r.target.yaw = p.yaw;
    }

    function removeRemoteAvatar(playerId) {
      const r = remoteAvatars[playerId];
      if (!r) return;
      scene.remove(r.group);
      delete remoteAvatars[playerId];
    }

    function updateRemoteAvatars(dt) {
      for (const id in remoteAvatars) {
        const r = remoteAvatars[id];
        const g = r.group;
        const dx = r.target.x - g.position.x, dz = r.target.z - g.position.z;
        const dist = Math.hypot(dx, dz);
        g.position.x += dx * Math.min(1, dt * 10);
        g.position.y += (r.target.y - g.position.y) * Math.min(1, dt * 10);
        g.position.z += dz * Math.min(1, dt * 10);
        let diff = r.target.yaw - g.rotation.y;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        g.rotation.y += diff * Math.min(1, dt * 8);
        if (dist > 0.05) {
          r.walk += dt * 11;
          const swing = Math.sin(r.walk) * 0.75;
          r.limbs.leftLeg.rotation.x = swing;
          r.limbs.rightLeg.rotation.x = -swing;
          r.limbs.leftArm.rotation.x = -swing * 0.85;
          r.limbs.rightArm.rotation.x = swing * 0.85;
        } else {
          r.limbs.leftLeg.rotation.x *= 0.8;
          r.limbs.rightLeg.rotation.x *= 0.8;
          r.limbs.leftArm.rotation.x *= 0.8;
          r.limbs.rightArm.rotation.x *= 0.8;
        }
      }
    }

    let netSendTimer = 0;
    function updateNetworking(dt, isMoving) {
      updateRemoteAvatars(dt);
      netSendTimer -= dt;
      if (netSendTimer <= 0 && window.SharedNetwork) {
        netSendTimer = 0.08; // ~12 updates/sec is plenty for a home LAN
        window.SharedNetwork.sendTransform(player.position.x, player.position.y, player.position.z, player.rotation.y, isMoving ? "walk" : "idle");
      }
    }

    if (window.SharedNetwork) {
      window.SharedNetwork.onPlayerJoined = spawnRemoteAvatar;
      window.SharedNetwork.onPlayerUpdated = updateRemoteAvatarMesh;
      window.SharedNetwork.onPlayerLeft = removeRemoteAvatar;
      window.SharedNetwork.connect(window.WORLD_ID || "default", Profile).then((ok) => {
        if (ok) {
          Profile.markVisited(window.WORLD_ID || "default");
          toast("Connected to the relay \u2014 other players can see you here!", 3200);
        }
        if (window.SharedChat && window.SharedChat.toggleEl) window.SharedChat.paintToggle(window.SharedChat.toggleEl);
      });
    }

    if (window.SharedChat) {
      window.SharedChat.init({
        anchorEl: document.getElementById("micBtn"),
        localSend: (text) => sendChat(text),
        displayIncoming: (who, text) => logChat(who, text)
      });
    }

    renderBag();
    applyMargotOutfit();
    renderTitleScreen();
    animate();
