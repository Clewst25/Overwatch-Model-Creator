// Three.js viewport: 3D preview with orbit, zoom, and joint selection.

let threeRenderer = null;
let threeScene = null;
let threeCamera = null;
let threeControls = null;
let threeCharacterGroup = null;
let threeGrid = null;
let threeWorldAxes = null;
let threeLastCharacterSignature = "";
let threeLastWidth = 0;
let threeLastHeight = 0;
let threeRaycaster = null;
let threePointerDown = null;
let threeAxisGroup = null;
let threeAxisDrag = null;
let threeHoveredJoint = null;
let threeHoveredBone = null;
let threeHoveredEffect = null;
let threeCameraControlsElement = null;

const _tmpUp = new THREE.Vector3(0, 1, 0);
const _tmpDir = new THREE.Vector3();

function clearGroupChildren(group, jointsMap, bonesMap) {
  if (!group) return;
  while (group.children.length) {
    const object = group.children[0];
    group.remove(object);
    disposeThreeObject(object);
  }
  if (jointsMap) jointsMap.clear();
  if (bonesMap) bonesMap.clear();
}

function createSegmentedBeam(bone, theme) {
  const geo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(),
    new THREE.Vector3(),
  ]);
  const mat = new THREE.LineBasicMaterial({
    color: beamColorToHex(bone.color) || theme.boneColor || 0x3899e8,
  });
  const line = new THREE.Line(geo, mat);
  line.userData = { type: "bone", id: bone.id };
  return line;
}

function updateSegmentedBeamVertices(line, a, b) {
  const pos = line.geometry.attributes.position;
  pos.setXYZ(0, a.x, a.y, a.z);
  pos.setXYZ(1, b.x, b.y, b.z);
  pos.needsUpdate = true;
}

function buildPersistentGizmo(group) {
  const root = new THREE.Group();
  const makeMat = (hex) =>
    new THREE.MeshStandardMaterial({
      color: hex,
      emissive: hex,
      emissiveIntensity: 0.15,
      depthTest: false,
    });
  const materials = {
    x: makeMat(0xef5350),
    y: makeMat(0x43a047),
    z: makeMat(0x287be0),
  };
  const geo = new THREE.ConeGeometry(0.09, 0.24, 10);

  const xCone = new THREE.Mesh(geo, materials.x);
  xCone.position.set(1, 0, 0);
  xCone.rotation.z = -Math.PI / 2;
  xCone.userData = { axis: "x", isAxisHandle: true };

  const yCone = new THREE.Mesh(geo, materials.y);
  yCone.position.set(0, 1, 0);
  yCone.userData = { axis: "y", isAxisHandle: true };

  const zCone = new THREE.Mesh(geo, materials.z);
  zCone.position.set(0, 0, 1);
  zCone.rotation.x = Math.PI / 2;
  zCone.userData = { axis: "z", isAxisHandle: true };

  root.add(xCone, yCone, zCone);
  group.add(root);
  return { root, materials };
}

const threeCache = {
  topologyKey: "",
  joints: new Map(), // joint.id -> { mesh }
  bones: new Map(), // bone.id -> { mesh, line }
  effects: new Map(), // effect.id -> { root, meshes }
  geometries: new Map(), // key -> THREE.BufferGeometry
  materials: new Map(), // key -> THREE.Material
  gizmo: null, // { root, axes: { x, y, z }, hits: [] }
};

function getSharedGeometry(key, factory) {
  let geo = threeCache.geometries.get(key);
  if (!geo) {
    geo = factory();
    threeCache.geometries.set(key, geo);
  }
  return geo;
}

function getSharedMaterial(key, factory) {
  let mat = threeCache.materials.get(key);
  if (!mat) {
    mat = factory();
    threeCache.materials.set(key, mat);
  }
  return mat;
}

function computeTopologyKey(joints, bones, effects, themeKey) {
  const jKey = joints.map((j) => j.id).join(",");
  const bKey = bones
    .map((b) => `${b.id}:${b.beamType || "cyl"}:${b.color || ""}`)
    .join(",");
  const eKey = effects.map((e) => `${e.id}:${e.effectType}`).join(",");
  return `${themeKey}|J:${jKey}|B:${bKey}|E:${eKey}`;
}

function createSelectionOutline(geometry, scale = 1.08) {
  const material = new THREE.MeshBasicMaterial({
    color: 0xff9e35,
    side: THREE.BackSide,
    depthTest: true,
    depthWrite: false,
  });
  const outline = new THREE.Mesh(geometry, material);
  outline.scale.setScalar(scale);
  outline.renderOrder = 10;
  outline.visible = false;
  outline.userData.isSelectionOutline = true;
  return outline;
}

function rebuildCharacterTopology(joints, bones, effects, theme) {
  clearGroupChildren(threeCharacterGroup, threeCache.joints, threeCache.bones);
  threeCache.effects.clear();

  const jointGeo = getSharedGeometry(
    "jointSphere",
    () => new THREE.SphereGeometry(1, 14, 10)
  );
  const boneGeo = getSharedGeometry(
    "boneCyl",
    () => new THREE.CylinderGeometry(1, 1, 1, 10, 1, false)
  );

  for (const joint of joints) {
    const mat = new THREE.MeshStandardMaterial({ color: theme.jointColor });
    const mesh = new THREE.Mesh(jointGeo, mat);
    mesh.userData = { type: "joint", id: joint.id };
    const outline = createSelectionOutline(jointGeo, 1.16);
    mesh.add(outline);
    threeCharacterGroup.add(mesh);
    threeCache.joints.set(joint.id, { mesh, outline });
  }

  for (const bone of bones) {
    const hex =
      bone.beamType === "Good Beam" || bone.beamType === "Bad Beam"
        ? beamColorToHex(bone.color)
        : theme.boneColor;
    if (bone.beamType === "wave" || bone.beamType === "chain") {
      const line = createSegmentedBeam(bone, theme);
      const outlineMesh = new THREE.Mesh(
        boneGeo,
        new THREE.MeshBasicMaterial({ color: 0xff9e35, side: THREE.BackSide, depthWrite: false })
      );
      outlineMesh.visible = false;
      outlineMesh.renderOrder = 10;
      threeCharacterGroup.add(line, outlineMesh);
      threeCache.bones.set(bone.id, { line, outlineMesh, beamType: bone.beamType });
    } else {
      const mat = new THREE.MeshStandardMaterial({ color: hex });
      const mesh = new THREE.Mesh(boneGeo, mat);
      mesh.userData = { type: "bone", id: bone.id };
      const outline = createSelectionOutline(boneGeo, 1.13);
      mesh.add(outline);
      threeCharacterGroup.add(mesh);
      threeCache.bones.set(bone.id, { mesh, outline, beamType: "cyl" });
    }
  }

  for (const effect of effects) {
    const root = new THREE.Group();
    root.userData = { type: "effect", id: effect.id };
    const hex = beamColorToHex(effect.color);
    const solid = new THREE.MeshStandardMaterial({ color: hex, transparent: true, opacity: 0.48, roughness: 0.45, metalness: 0.05 });
    const line = new THREE.MeshBasicMaterial({ color: hex, wireframe: true, transparent: true, opacity: 0.9 });
    const addMesh = (geometry, material = solid) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.userData = { type: "effect", id: effect.id };
      mesh.add(createSelectionOutline(geometry, 1.09));
      root.add(mesh);
      return mesh;
    };
    switch (effect.effectType) {
      case "Sphere":
        addMesh(new THREE.SphereGeometry(1, 20, 14));
        break;
      case "Light Shaft": {
        const shaft = addMesh(new THREE.CylinderGeometry(0.22, 0.22, 2.2, 14));
        shaft.material = solid.clone();
        shaft.material.opacity = 0.28;
        addMesh(new THREE.CylinderGeometry(0.08, 0.08, 2.35, 10), line);
        break;
      }
      case "Orb":
        addMesh(new THREE.SphereGeometry(0.68, 20, 14));
        addMesh(new THREE.SphereGeometry(1, 16, 12), line);
        break;
      case "Ring":
        addMesh(new THREE.TorusGeometry(0.85, 0.12, 8, 32), line);
        break;
      case "Cloud": {
        [[-0.42,0,0,0.55],[0.35,0.08,0,0.62],[0,0.34,0,0.58]].forEach(([x,y,z,r]) => {
          const m = addMesh(new THREE.SphereGeometry(r, 14, 10));
          m.position.set(x,y,z);
        });
        break;
      }
      case "Sparkles": {
        [[0,0.65,0],[-0.58,-0.22,0.12],[0.55,-0.25,-0.1],[0.05,0,0.62]].forEach(([x,y,z]) => {
          const m = addMesh(new THREE.OctahedronGeometry(0.24, 0), line);
          m.position.set(x,y,z);
        });
        break;
      }
      case "Good Aura":
      case "Bad Aura":
        addMesh(new THREE.TorusGeometry(0.95, 0.055, 8, 36), line);
        addMesh(new THREE.TorusGeometry(0.68, 0.035, 8, 36), line).rotation.x = Math.PI / 2;
        break;
    }
    threeCharacterGroup.add(root);
    threeCache.effects.set(effect.id, { root, meshes: root.children });
  }
}

function init3DViewport() {
  if (typeof THREE === "undefined") {
    statusMessage =
      "Three.js did not load. Check the script tags in index.html.";
    statusMessageUntil = frameCount + 240;
    return;
  }

  try {
    threeScene = new THREE.Scene();
    threeScene.background = new THREE.Color(
      themeMode === "dark" ? 0x171b24 : 0xf5f6f8
    );

    const aspect = viewW / (canvasH - 97);
    threeCamera = new THREE.PerspectiveCamera(48, aspect, 0.1, 200);
    threeCamera.position.set(0, 1.6, 14);
    threeCamera.far = 1000;
    threeCamera.updateProjectionMatrix();
    threeCamera.lookAt(0, 0, 0);

    threeRenderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    threeRenderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    threeRenderer.setSize(viewW, canvasH - 97, false);
    threeRenderer.domElement.style.position = "fixed";
    threeRenderer.domElement.style.left = "0px";
    threeRenderer.domElement.style.top = "0px";
    threeRenderer.domElement.style.width = viewW + "px";
    threeRenderer.domElement.style.height = canvasH - 97 + "px";
    threeRenderer.domElement.style.zIndex = "10";
    threeRenderer.domElement.style.display = "none";
    threeRenderer.domElement.style.pointerEvents = "none";
    threeRenderer.domElement.setAttribute(
      "aria-label",
      "3D character preview. Drag to orbit and scroll to zoom."
    );
    document.body.appendChild(threeRenderer.domElement);
    create3DCameraControls();

    const ambient = new THREE.AmbientLight(0xffffff, 0.8);
    threeScene.add(ambient);
    const keyLight = new THREE.DirectionalLight(0xffffff, 0.75);
    keyLight.position.set(5, 8, 10);
    threeScene.add(keyLight);

    // Large XZ ground grid. The camera's far plane is 1000 units, so this
    // covers the complete visible workspace while behaving as an infinite grid.
    // Three.js uses Y as the vertical axis; GridHelper is horizontal by default.
    threeGrid = new THREE.GridHelper(2000, 2000, 0x9aa7b8, 0xdce2ea);
    threeGrid.position.y = 0;
    for (const gridMaterial of Array.isArray(threeGrid.material)
      ? threeGrid.material
      : [threeGrid.material]) {
      gridMaterial.transparent = true;
      gridMaterial.opacity = 0.82;
    }
    threeScene.add(threeGrid);

    threeWorldAxes = new THREE.Group();
    const addWorldAxis = (start, end, color) => {
      const geometry = new THREE.BufferGeometry().setFromPoints([start, end]);
      const material = new THREE.LineBasicMaterial({
        color,
        transparent: true,
        opacity: 0.9,
        depthTest: false,
      });
      const line = new THREE.Line(geometry, material);
      line.renderOrder = 1;
      threeWorldAxes.add(line);
    };
    // X is red, Y is green, and Z (depth) is blue.
    addWorldAxis(
      new THREE.Vector3(-1000, 0.012, 0),
      new THREE.Vector3(1000, 0.012, 0),
      0xd94b4b
    );
    addWorldAxis(
      new THREE.Vector3(0, -1000, 0),
      new THREE.Vector3(0, 1000, 0),
      0x2e9b57
    );
    addWorldAxis(
      new THREE.Vector3(0, 0.012, -1000),
      new THREE.Vector3(0, 0.012, 1000),
      0x287be0
    );
    const originMarker = new THREE.Mesh(
      new THREE.SphereGeometry(0.075, 12, 8),
      new THREE.MeshBasicMaterial({ color: 0x303846, depthTest: false })
    );
    originMarker.position.set(0, 0.035, 0);
    originMarker.renderOrder = 2;
    threeWorldAxes.add(originMarker);
    threeScene.add(threeWorldAxes);

    threeCharacterGroup = new THREE.Group();
    threeScene.add(threeCharacterGroup);
    threeAxisGroup = new THREE.Group();
    threeScene.add(threeAxisGroup);

    if (typeof THREE.OrbitControls === "function") {
      threeControls = new THREE.OrbitControls(
        threeCamera,
        threeRenderer.domElement
      );
      threeControls.enableDamping = true;
      threeControls.dampingFactor = 0.08;
      threeControls.target.set(0, 0, 0);
      threeControls.update();
    } else {
      statusMessage =
        "OrbitControls did not load; check the script tags in index.html.";
      statusMessageUntil = frameCount + 240;
    }

    threeRaycaster = new THREE.Raycaster();
    // Capture pointerdown before OrbitControls sees it. If the gesture starts
    // on a joint, temporarily disable orbiting so dragging the joint cannot
    // rotate the camera. Empty-space gestures remain camera controls.
    threeRenderer.domElement.addEventListener(
      "pointerdown",
      handle3DPointerDown,
      true
    );
    threeRenderer.domElement.addEventListener("pointerup", handle3DPointerUp);
    threeRenderer.domElement.addEventListener(
      "pointermove",
      handle3DPointerMove
    );
    threeRenderer.domElement.addEventListener(
      "pointercancel",
      cancel3DPointerInteraction
    );
    threeRenderer.domElement.addEventListener("pointerleave", clear3DHover);

    update3DViewportLayout();
  } catch (error) {
    console.error("Could not initialise the 3D viewport:", error);
    statusMessage =
      "Could not initialise 3D preview. Check browser WebGL support.";
    statusMessageUntil = frameCount + 240;
  }
}

function apply3DTheme() {
  if (!threeScene) return;
  const dark = themeMode === "dark";
  threeScene.background.setHex(dark ? 0x171b24 : 0xf5f6f8);
  if (threeGrid) {
    const colors = dark ? [0x566273, 0x303946] : [0x9aa7b8, 0xdce2ea];
    const materials = Array.isArray(threeGrid.material)
      ? threeGrid.material
      : [threeGrid.material];
    materials.forEach((material, index) =>
      material.color.setHex(colors[index] || colors[0])
    );
  }
}

function toggleViewportMode() {
  // Never carry a 2D drag into the 3D viewport (or back again).
  dragging = false;
  threePointerDown = null;
  threeAxisDrag = null;
  if (threeControls) threeControls.enabled = true;
  if (viewportMode === "2D") {
    if (!threeRenderer || !threeScene || !threeCamera) {
      statusMessage =
        "3D preview isn't ready. Check the Three.js scripts in index.html.";
      statusMessageUntil = frameCount + 240;
      return;
    }
    viewportMode = "3D";
    statusMessage =
      "3D preview: drag to orbit, scroll to zoom. Edit joints in 2D mode.";
  } else {
    viewportMode = "2D";
    statusMessage = "Returned to 2D editing.";
  }
  statusMessageUntil = frameCount + 240;
  threeLastCharacterSignature = "";
  update3DViewportLayout();
}

function update3DViewportLayout() {
  if (!threeRenderer || !canvas || !canvas.elt) return;
  const rect = canvas.elt.getBoundingClientRect();
  const rendererCanvas = threeRenderer.domElement;
  const viewportHeight = height - 97;

  rendererCanvas.style.left = rect.left + "px";
  rendererCanvas.style.top = rect.top + 62 + "px";
  rendererCanvas.style.width = viewW + "px";
  rendererCanvas.style.height = viewportHeight + "px";
  rendererCanvas.style.display =
    currentScreen === "editor" && viewportMode === "3D" ? "block" : "none";
  rendererCanvas.style.pointerEvents =
    currentScreen === "editor" && viewportMode === "3D" ? "auto" : "none";
  if (threeCameraControlsElement) {
    threeCameraControlsElement.style.left = rect.left + viewW - 12 + "px";
    threeCameraControlsElement.style.top = rect.top + 74 + "px";
    threeCameraControlsElement.style.display =
      currentScreen === "editor" && viewportMode === "3D" ? "flex" : "none";
  }

  if (threeLastWidth !== viewW || threeLastHeight !== viewportHeight) {
    threeLastWidth = viewW;
    threeLastHeight = viewportHeight;
    threeRenderer.setSize(viewW, viewportHeight, false);
    threeCamera.aspect = viewW / viewportHeight;
    threeCamera.updateProjectionMatrix();
  }
}

function draw3DViewport() {
  if (!threeRenderer || !threeScene || !threeCamera) return;
  update3DViewportLayout();
  sync3DCharacter({
    joints,
    bones,
    effects,
    selectedId: selectedJoint,
    selectedBoneId: selectedBone,
    selectedEffectId: selectedEffect,
    hoveredId: threeHoveredJoint,
    theme: {
      key: themeMode,
      jointColor: themeMode == "dark" ? 0x58a6ff : 0x3899e8,
      boneColor: themeMode == "dark" ? 0x9aa7b8 : 0x6b7c93,
    },
    time: millis() * 0.001,
  });
  const activeJoint = threeAxisDrag
    ? joints.find((item) => item.id === threeAxisDrag.jointId)
    : getSelectedJoint();
  sync3DAxisGizmo(activeJoint, threeAxisDrag ? threeAxisDrag.axis : null);
  if (threeControls) threeControls.update();
  if (threeGrid && threeControls) {
    threeGrid.position.x = Math.round(threeControls.target.x);
    threeGrid.position.z = Math.round(threeControls.target.z);
  }
  threeRenderer.render(threeScene, threeCamera);
}

function create3DCameraControls() {
  if (threeCameraControlsElement || !threeRenderer) return;
  const panel = document.createElement("div");
  panel.setAttribute("aria-label", "3D camera controls");
  panel.style.position = "fixed";
  panel.style.zIndex = "11";
  panel.style.display = "none";
  panel.style.flexDirection = "row";
  panel.style.gap = "6px";
  panel.style.transform = "translateX(-100%)";
  panel.style.padding = "6px";
  panel.className = "three-camera-controls";
  panel.style.background = "var(--panel-bg)";
  panel.style.border = "1px solid var(--panel-border)";
  panel.style.borderRadius = "8px";
  panel.style.boxShadow = "0 2px 8px rgba(0,0,0,0.18)";

  const addButton = (label, title, action) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.title = title;
    button.setAttribute("aria-label", title);
    button.style.padding = "7px 10px";
    button.style.border = "1px solid var(--control-border)";
    button.style.borderRadius = "5px";
    button.style.background = "var(--control-bg)";
    button.style.color = "var(--text-primary)";
    button.style.font = "12px Arial, sans-serif";
    button.style.cursor = "pointer";
    button.addEventListener("mouseenter", () => {
      button.style.background = "var(--control-hover)";
    });
    button.addEventListener("mouseleave", () => {
      button.style.background = "var(--control-bg)";
    });
    button.addEventListener("pointerdown", (event) => {
      event.stopPropagation();
    });
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      action();
    });
    panel.appendChild(button);
  };

  addButton("Home", "Reset camera to the default view", reset3DCamera);
  addButton(
    "Focus",
    "Focus camera on the selected joint or bone",
    focus3DSelection
  );
  addButton("Fit All", "Frame all joints in the viewport", frame3DCharacter);
  document.body.appendChild(panel);
  threeCameraControlsElement = panel;
}

function reset3DCamera() {
  if (!threeCamera || !threeControls) return;
  threeControls.enabled = true;
  threeControls.target.set(0, 0, 0);
  threeCamera.position.set(0, 1.6, 14);
  threeCamera.lookAt(threeControls.target);
  threeControls.update();
}

function focus3DSelection() {
  if (!threeCamera || !threeControls) return;
  let target = null;
  const joint = getSelectedJoint();
  if (joint) {
    target = jointToThreePosition(joint);
  } else if (selectedBone !== null) {
    const bone = bones.find((item) => item.id === selectedBone);
    const from = bone && joints.find((item) => item.id === bone.from);
    const to = bone && joints.find((item) => item.id === bone.to);
    if (from && to)
      target = jointToThreePosition(from)
        .add(jointToThreePosition(to))
        .multiplyScalar(0.5);
  }
  if (!target) {
    statusMessage = "Select a joint or bone to focus the camera.";
    statusMessageUntil = frameCount + 150;
    return;
  }
  move3DCameraTarget(target, false);
}

function frame3DCharacter() {
  if (!threeCamera || !threeControls) return;
  if (!joints.length) {
    reset3DCamera();
    return;
  }
  const points = joints.map(jointToThreePosition);
  const bounds = new THREE.Box3().setFromPoints(points);
  const center = bounds.getCenter(new THREE.Vector3());
  const size = bounds.getSize(new THREE.Vector3());
  const verticalHalfFov = THREE.MathUtils.degToRad(threeCamera.fov / 2);
  const aspect = Math.max(threeCamera.aspect || 1, 0.1);
  const fitHeight = Math.max(size.y, 0.7) / 2 / Math.tan(verticalHalfFov);
  const fitWidth =
    Math.max(size.x, 0.7) / 2 / (Math.tan(verticalHalfFov) * aspect);
  const distance = Math.max(fitHeight, fitWidth, size.z * 0.75, 2.5) * 1.35;
  move3DCameraTarget(center, true, distance);
}

function move3DCameraTarget(target, fitCharacter, distance) {
  const offset = threeCamera.position.clone().sub(threeControls.target);
  if (offset.lengthSq() < 0.001) offset.set(0, 0.2, 1);
  const currentDistance = offset.length();
  const direction = offset.normalize();
  threeControls.target.copy(target);
  if (fitCharacter) {
    threeCamera.position.copy(target).addScaledVector(direction, distance);
  } else {
    threeCamera.position
      .copy(target)
      .addScaledVector(direction, Math.max(currentDistance, 0.1));
  }
  threeCamera.lookAt(target);
  threeCamera.updateProjectionMatrix();
  threeControls.update();
}

function sync3DCharacter(state) {
  const { joints, bones, effects, selectedId, selectedBoneId, selectedEffectId, hoveredId, theme } = state;
  const topologyKey = computeTopologyKey(joints, bones, effects, theme.key);

  if (topologyKey !== threeCache.topologyKey) {
    rebuildCharacterTopology(joints, bones, effects, theme);
    threeCache.topologyKey = topologyKey;
  }

  const jointPosMap = new Map();
  for (const joint of joints) {
    const pos = jointToThreePosition(joint);
    jointPosMap.set(joint.id, pos);
    const entry = threeCache.joints.get(joint.id);
    if (!entry) continue;

    entry.mesh.position.copy(pos);
    const isSelected = joint.id === selectedId;
    entry.mesh.material.color.setHex(theme.jointColor);
    if (entry.outline) entry.outline.visible = isSelected;
    const radius = joint.radius ?? 0.12;
    const scale =
      joint.id === selectedId
        ? radius * 1.25
        : joint.id === hoveredId
        ? radius * 1.12
        : radius;
    entry.mesh.scale.setScalar(scale);
  }

  const up = _tmpUp; // module-level THREE.Vector3(0, 1, 0)
  const dir = _tmpDir; // module-level THREE.Vector3()
  for (const bone of bones) {
    const entry = threeCache.bones.get(bone.id);
    const a = jointPosMap.get(bone.from);
    const b = jointPosMap.get(bone.to);
    if (!entry || !a || !b) continue;

    const isSelectedBone = bone.id === selectedBoneId;
    const boneHex = bone.beamType === "Good Beam" || bone.beamType === "Bad Beam" ? beamColorToHex(bone.color) : theme.boneColor;
    if (entry.beamType !== "cyl") {
      entry.line.material.color.setHex(boneHex);
      updateSegmentedBeamVertices(entry.line, a, b, bone, state.time);
      if (entry.outlineMesh) {
        entry.outlineMesh.visible = isSelectedBone;
        entry.outlineMesh.position.set((a.x + b.x) * 0.5, (a.y + b.y) * 0.5, (a.z + b.z) * 0.5);
        entry.outlineMesh.quaternion.setFromUnitVectors(up, dir.clone().normalize());
        const thickness = bone.thickness ?? 0.06;
        entry.outlineMesh.scale.set(thickness * 1.55, Math.max(dir.length(), 0.001), thickness * 1.55);
      }
      continue;
    }
    entry.mesh.material.color.setHex(boneHex);
    if (entry.outline) entry.outline.visible = isSelectedBone;

    dir.set(b.x - a.x, b.y - a.y, b.z - a.z);
    const len = dir.length();
    if (len < 1e-5) {
      entry.mesh.visible = false;
      continue;
    }
    entry.mesh.visible = true;
    entry.mesh.position.set(
      (a.x + b.x) * 0.5,
      (a.y + b.y) * 0.5,
      (a.z + b.z) * 0.5
    );
    entry.mesh.quaternion.setFromUnitVectors(up, dir.multiplyScalar(1 / len));
    const thickness = bone.thickness ?? 0.06;
    entry.mesh.scale.set(thickness, len, thickness);
  }

  for (const effect of effects) {
    const entry = threeCache.effects.get(effect.id);
    if (!entry) continue;
    const position = getEffectEditorPosition(effect);
    if (!position) { entry.root.visible = false; continue; }
    entry.root.visible = true;
    const world = jointToThreePosition(position);
    entry.root.position.copy(world);
    const size = Math.max(0.03, Number(effect.size) || 1);
    entry.root.scale.setScalar(size);
    const selected = effect.id === selectedEffectId;
    const hex = beamColorToHex(effect.color);
    entry.meshes.forEach((mesh) => {
      if (mesh.material && mesh.material.color) mesh.material.color.setHex(hex);
      if (mesh.material && "opacity" in mesh.material) mesh.material.opacity = effect.effectType === "Light Shaft" ? 0.28 : 0.48;
      const outline = mesh.children.find((child) => child.userData && child.userData.isSelectionOutline);
      if (outline) outline.visible = selected;
    });
  }
}

function sync3DAxisGizmo(selectedJoint, activeAxis) {
  if (!threeCache.gizmo) {
    threeCache.gizmo = buildPersistentGizmo(threeAxisGroup);
  }
  const { root, materials } = threeCache.gizmo;
  if (!selectedJoint) {
    root.visible = false;
    return;
  }
  root.visible = true;
  root.position.copy(jointToThreePosition(selectedJoint));
  materials.x.emissiveIntensity = activeAxis === "x" ? 0.8 : 0.15;
  materials.y.emissiveIntensity = activeAxis === "y" ? 0.8 : 0.15;
  materials.z.emissiveIntensity = activeAxis === "z" ? 0.8 : 0.15;
}

function handle3DPointerDown(event) {
  if (
    viewportMode !== "3D" ||
    currentScreen !== "editor" ||
    !threeRaycaster ||
    !threeCamera ||
    !threeCharacterGroup ||
    !threeRenderer
  ) {
    threePointerDown = null;
    return;
  }

  const axisHit = find3DAxisAtPointer(event);
  if (axisHit && selectedJoint !== null) {
    // Axis interaction must keep the owning joint selected so its values stay visible.
    const joint = getSelectedJoint();
    if (!joint) return;
    selectedJoint = joint.id;
    selectedBone = null;
    selectedEffect = null;
    syncProperties();
    const axis = axisHit.axis;
    const origin = jointToThreePosition(joint);
    const axisVector =
      axis === "x"
        ? new THREE.Vector3(1, 0, 0)
        : axis === "y"
        ? new THREE.Vector3(0, 1, 0)
        : new THREE.Vector3(0, 0, 1);
    const startScreen = projectThreePoint(
      origin,
      event.currentTarget.getBoundingClientRect()
    );
    const endScreen = projectThreePoint(
      origin.clone().add(axisVector),
      event.currentTarget.getBoundingClientRect()
    );
    beginHistoryAction();
    threeAxisDrag = {
      pointerId: event.pointerId,
      axis,
      startX: event.clientX,
      startY: event.clientY,
      jointId: joint.id,
      startValue: joint[axis],
      screenDX: endScreen.x - startScreen.x,
      screenDY: endScreen.y - startScreen.y,
    };
    threePointerDown = {
      x: event.clientX,
      y: event.clientY,
      pointerId: event.pointerId,
      jointId: joint.id,
      axis,
    };
    if (threeControls) threeControls.enabled = false;
    if (event.currentTarget.setPointerCapture) {
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch (_) {}
    }
    event.preventDefault();
    return;
  }

  const jointId = find3DJointAtPointer(event);
  const boneId = jointId === null ? find3DBoneAtPointer(event) : null;
  const effectId = jointId === null && boneId === null ? find3DEffectAtPointer(event) : null;
  threePointerDown = {
    x: event.clientX,
    y: event.clientY,
    pointerId: event.pointerId,
    jointId,
    boneId,
    effectId,
  };
  // Clicks on any editable object belong to the editor; empty-space drags belong to the camera.
  if (threeControls)
    threeControls.enabled = jointId === null && boneId === null && effectId === null;
  if (
    (jointId !== null || boneId !== null || effectId !== null) &&
    event.currentTarget.setPointerCapture
  ) {
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch (_) {}
  }
}

function handle3DPointerMove(event) {
  if (threeAxisDrag && threeAxisDrag.pointerId === event.pointerId) {
    move3DJointAlongAxis(event);
    return;
  }

  // Do not update hover feedback during a press/drag gesture. This prevents
  // camera orbiting or axis dragging from flickering the highlighted element.
  if (threePointerDown || viewportMode !== "3D" || currentScreen !== "editor")
    return;
  update3DHover(event);
}

function move3DJointAlongAxis(event) {
  const drag = threeAxisDrag;
  const joint = joints.find((item) => item.id === drag.jointId);
  if (!joint) return;

  const dx = event.clientX - drag.startX;
  const dy = event.clientY - drag.startY;
  const projectedLengthSq =
    drag.screenDX * drag.screenDX + drag.screenDY * drag.screenDY;
  if (projectedLengthSq < 4) return;
  const projectedDelta =
    (dx * drag.screenDX + dy * drag.screenDY) / projectedLengthSq;
  // The editor's 2D Y coordinate increases downward, unlike Three.js world Y.
  const axisDirection = drag.axis === "y" ? -1 : 1;
  const nextValue =
    drag.startValue + projectedDelta * WORKSHOP_UNITS_PER_METRE * axisDirection;
  if (!Number.isFinite(nextValue)) return;
  if (
    Math.abs(
      (Number.isFinite(joint[drag.axis]) ? joint[drag.axis] : 0) - nextValue
    ) > 0.001
  ) {
    joint[drag.axis] = Number(nextValue.toFixed(2));
    characterIsDirty = true;
    syncProperties();
    threeLastCharacterSignature = "";
  }
  event.preventDefault();
}

function update3DHover(event) {
  if (!threeRenderer || !threeCharacterGroup || !threeAxisGroup) return;
  const axisHit = find3DAxisAtPointer(event);
  const jointId = axisHit ? null : find3DJointAtPointer(event);
  const boneId =
    axisHit || jointId !== null ? null : find3DBoneAtPointer(event);
  const effectId =
    axisHit || jointId !== null || boneId !== null ? null : find3DEffectAtPointer(event);

  const nextJoint = jointId === null ? null : jointId;
  const nextBone = boneId === null ? null : boneId;
  const nextEffect = effectId === null ? null : effectId;
  const changed =
    nextJoint !== threeHoveredJoint || nextBone !== threeHoveredBone || nextEffect !== threeHoveredEffect;
  threeHoveredJoint = nextJoint;
  threeHoveredBone = nextBone;
  threeHoveredEffect = nextEffect;
  threeRenderer.domElement.style.cursor = axisHit
    ? "grab"
    : jointId !== null || boneId !== null || effectId !== null
    ? "pointer"
    : "default";

  if (changed) threeLastCharacterSignature = "";
}

function clear3DHover() {
  const changed = threeHoveredJoint !== null || threeHoveredBone !== null || threeHoveredEffect !== null;
  threeHoveredJoint = null;
  threeHoveredBone = null;
  threeHoveredEffect = null;
  if (threeRenderer && threeRenderer.domElement)
    threeRenderer.domElement.style.cursor = "default";
  if (changed) threeLastCharacterSignature = "";
}

function handle3DPointerUp(event) {
  if (!threePointerDown || threePointerDown.pointerId !== event.pointerId) {
    if (threeControls) threeControls.enabled = true;
    return;
  }
  const start = threePointerDown;
  threePointerDown = null;
  const wasAxisDrag = !!threeAxisDrag;
  threeAxisDrag = null;
  if (threeControls) threeControls.enabled = true;
  if (wasAxisDrag) {
    commitHistoryAction();
    return;
  }

  const dx = event.clientX - start.x;
  const dy = event.clientY - start.y;
  if (
    start.axis ||
    dx * dx + dy * dy > 36 ||
    viewportMode !== "3D" ||
    currentScreen !== "editor"
  )
    return;

  if (start.jointId !== null) {
    selectedJoint = start.jointId;
    selectedBone = null;
    selectedEffect = null;

    // Use the existing Connect Bones toolbar mode in 3D as well as 2D:
    // click a starting joint, then click a different joint to connect them.
    if (connectMode) {
      if (connectStart === null) {
        connectStart = start.jointId;
        statusMessage = "Select another joint to create the bone.";
        statusMessageUntil = frameCount + 180;
      } else if (connectStart !== start.jointId) {
        beginHistoryAction();
        const newBone = addBone(connectStart, start.jointId);
        if (newBone) {
          characterIsDirty = true;
          selectedBone = newBone.id;
          selectedJoint = null;
          // Creating one bone completes the connection action.
          connectMode = false;
          connectStart = null;
          statusMessage = "Bone created.";
          statusMessageUntil = frameCount + 180;
          commitHistoryAction();
        } else {
          cancelHistoryAction();
          statusMessage = "Those joints are already connected.";
          statusMessageUntil = frameCount + 180;
        }
        connectStart = null;
      } else {
        // Clicking the same joint again cancels the pending connection.
        connectStart = null;
        statusMessage = "Bone connection cancelled.";
        statusMessageUntil = frameCount + 120;
      }
    }
  } else if (start.boneId !== null) {
    selectedJoint = null;
    selectedBone = start.boneId;
    selectedEffect = null;
  } else if (start.effectId !== null && start.effectId !== undefined) {
    selectedJoint = null;
    selectedBone = null;
    selectedEffect = start.effectId;
  } else {
    // Clicking empty space deselects the current object.
    selectedJoint = null;
    selectedBone = null;
    selectedEffect = null;
  }

  dragging = false;
  refreshJointSelect();
  refreshBoneSelect();
  syncProperties();
  threeLastCharacterSignature = "";
}

function cancel3DPointerInteraction(event) {
  const cancelledAxisDrag =
    threeAxisDrag && (!event || threeAxisDrag.pointerId === event.pointerId);
  if (
    threePointerDown &&
    (!event || threePointerDown.pointerId === event.pointerId)
  )
    threePointerDown = null;
  if (cancelledAxisDrag) threeAxisDrag = null;
  if (cancelledAxisDrag) commitHistoryAction();
  dragging = false;
  if (threeControls) threeControls.enabled = true;
}

function find3DAxisAtPointer(event) {
  if (!threeAxisGroup || selectedJoint === null) return null;
  const rect = threeRenderer.domElement.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  const pointer = new THREE.Vector2(
    ((event.clientX - rect.left) / rect.width) * 2 - 1,
    -((event.clientY - rect.top) / rect.height) * 2 + 1
  );
  threeRaycaster.setFromCamera(pointer, threeCamera);
  const hits = threeRaycaster.intersectObjects(threeAxisGroup.children, true);
  for (const hit of hits) {
    let obj = hit.object;
    while (obj) {
      if (obj.userData && obj.userData.isAxisHandle) return obj.userData;
      obj = obj.parent;
    }
  }
  return null;
}

function projectThreePoint(point, rect) {
  const projected = point.clone().project(threeCamera);
  return {
    x: rect.left + ((projected.x + 1) * rect.width) / 2,
    y: rect.top + ((1 - projected.y) * rect.height) / 2,
  };
}

function find3DJointAtPointer(event) {
  const rect = threeRenderer.domElement.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  const pointer = new THREE.Vector2(
    ((event.clientX - rect.left) / rect.width) * 2 - 1,
    -((event.clientY - rect.top) / rect.height) * 2 + 1
  );
  threeRaycaster.setFromCamera(pointer, threeCamera);
  const jointMeshes = threeCharacterGroup.children.filter(
    (object) => object.userData && object.userData.type == "joint"
  );
  const hits = threeRaycaster.intersectObjects(jointMeshes, false);
  return hits.length ? hits[0].object.userData.id : null;
}

function find3DBoneAtPointer(event) {
  const rect = threeRenderer.domElement.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  const pointer = new THREE.Vector2(
    ((event.clientX - rect.left) / rect.width) * 2 - 1,
    -((event.clientY - rect.top) / rect.height) * 2 + 1
  );
  threeRaycaster.setFromCamera(pointer, threeCamera);
  const boneMeshes = threeCharacterGroup.children.filter(
    (object) => object.userData && object.userData.type === "bone"
  );
  const hits = threeRaycaster.intersectObjects(boneMeshes, false);
  return hits.length ? hits[0].object.userData.id : null;
}

function find3DEffectAtPointer(event) {
  const rect = threeRenderer.domElement.getBoundingClientRect();
  if (!rect.width || !rect.height || !threeCharacterGroup) return null;
  const pointer = new THREE.Vector2(
    ((event.clientX - rect.left) / rect.width) * 2 - 1,
    -((event.clientY - rect.top) / rect.height) * 2 + 1
  );
  threeRaycaster.setFromCamera(pointer, threeCamera);
  const effectRoots = Array.from(threeCache.effects.values()).flatMap((entry) => entry.meshes);
  const hits = threeRaycaster.intersectObjects(effectRoots, false);
  return hits.length ? hits[0].object.userData.id : null;
}

function jointToThreePosition(joint) {
  const position = editorToWorkshopPosition(joint.x, joint.y, joint.z);
  return new THREE.Vector3(position.x, position.y, position.z);
}

function beamColorToHex(name) {
  const rgb = workshopColors[name] || workshopColors.Blue || [39, 170, 255];
  return (
    (Math.round(rgb[0]) << 16) | (Math.round(rgb[1]) << 8) | Math.round(rgb[2])
  );
}

function createThreeTextSprite(text) {
  const labelCanvas = document.createElement("canvas");
  const context = labelCanvas.getContext("2d");
  const fontSize = 44;
  context.font = "bold " + fontSize + "px Arial";
  const measured = Math.ceil(context.measureText(text).width);
  labelCanvas.width = Math.max(128, measured + 24);
  labelCanvas.height = 64;
  const resizedContext = labelCanvas.getContext("2d");
  resizedContext.font = "bold " + fontSize + "px Arial";
  resizedContext.textAlign = "center";
  resizedContext.textBaseline = "middle";
  resizedContext.fillStyle = "rgba(35,40,52,0.86)";
  resizedContext.fillText(text, labelCanvas.width / 2, labelCanvas.height / 2);

  const texture = new THREE.CanvasTexture(labelCanvas);
  texture.minFilter = THREE.LinearFilter;
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
  });
  const sprite = new THREE.Sprite(material);
  const scale = 0.009;
  sprite.scale.set(labelCanvas.width * scale, labelCanvas.height * scale, 1);
  sprite.renderOrder = 2;
  return sprite;
}

function disposeThreeObject(object) {
  if (object.geometry && typeof object.geometry.dispose === "function")
    object.geometry.dispose();
  if (object.material) {
    const materials = Array.isArray(object.material)
      ? object.material
      : [object.material];
    for (const material of materials) {
      if (material.map && typeof material.map.dispose === "function")
        material.map.dispose();
      if (typeof material.dispose === "function") material.dispose();
    }
  }
  if (object.children) {
    for (const child of object.children) disposeThreeObject(child);
  }
}

function addUniqueBone3D(bone, from, to, hex) {
  const dir = new THREE.Vector3().subVectors(to, from);
  const length = dir.length();
  if (length < 0.0001) return;

  const unit = dir.clone().normalize();
  const mid = from.clone().add(to).multiplyScalar(0.5);
  const orient = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    unit
  );
  const upRef =
    Math.abs(unit.y) < 0.9
      ? new THREE.Vector3(0, 1, 0)
      : new THREE.Vector3(1, 0, 0);
  const perp = new THREE.Vector3().crossVectors(unit, upRef).normalize();

  const attach = (obj) => {
    obj.userData.boneId = bone.id;
    obj.renderOrder = 2;
    threeCharacterGroup.add(obj);
  };

  const addCylinder = (radius, color, opacity = 1, offset = null) => {
    const mat =
      opacity < 1
        ? new THREE.MeshBasicMaterial({
            color,
            transparent: true,
            opacity,
            depthWrite: false,
          })
        : new THREE.MeshStandardMaterial({
            color,
            roughness: 0.45,
            metalness: 0.12,
          });
    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(radius, radius, length, 8, 1, false),
      mat
    );
    mesh.position.copy(mid);
    if (offset) mesh.position.add(offset);
    mesh.quaternion.copy(orient);
    attach(mesh);
  };

  const addWave = (amp, freq, color) => {
    const pts = [];
    const steps = 16;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const p = from.clone().lerp(to, t);
      p.addScaledVector(perp, Math.sin(t * Math.PI * 2 * freq) * amp);
      pts.push(p);
    }
    attach(
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(pts),
        new THREE.LineBasicMaterial({ color })
      )
    );
  };

  switch (bone.beamType) {
    case "Good Beam":
      addCylinder(0.045, hex);
      for (const endPt of [from, to]) {
        const cap = new THREE.Mesh(
          new THREE.SphereGeometry(0.068, 10, 8),
          new THREE.MeshStandardMaterial({ color: hex })
        );
        cap.position.copy(endPt);
        attach(cap);
      }
      break;
    case "Bad Beam": {
      const segs = Math.max(2, Math.floor(length / 0.35));
      for (let i = 0; i < segs; i += 2) {
        const s = from.clone().lerp(to, i / segs);
        const e = from.clone().lerp(to, Math.min(1, (i + 1.2) / segs));
        const m = new THREE.Mesh(
          new THREE.CylinderGeometry(0.05, 0.05, s.distanceTo(e), 8),
          new THREE.MeshStandardMaterial({ color: hex })
        );
        m.position.copy(s).add(e).multiplyScalar(0.5);
        m.quaternion.copy(orient);
        attach(m);
      }
      addCylinder(0.015, 0xffffff, 0.85);
      break;
    }
    case "Grapple Beam":
      addCylinder(0.055, 0x414854);
      addCylinder(0.028, 0xdbe2ee);
      break;
    case "Brigitte Flail Chain Beam":
    case "Junkrat Trap Chain Beam": {
      const isJunkrat = bone.beamType === "Junkrat Trap Chain Beam";
      const count = Math.max(
        2,
        Math.min(18, Math.floor(length / (isJunkrat ? 0.2 : 0.24)))
      );
      for (let i = 0; i < count; i++) {
        const link = new THREE.Mesh(
          new THREE.TorusGeometry(
            isJunkrat ? 0.052 : 0.068,
            isJunkrat ? 0.016 : 0.014,
            8,
            12
          ),
          new THREE.MeshStandardMaterial({
            color: isJunkrat ? 0x3a3e46 : 0x9aa5b6,
            metalness: 0.35,
            roughness: 0.4,
          })
        );
        link.position.copy(from).lerp(to, (i + 0.5) / count);
        link.quaternion.copy(orient);
        if (i % 2 === 1) link.rotateY(Math.PI / 2);
        attach(link);
      }
      break;
    }
    case "Echo Focusing Beam":
      addCylinder(0.075, 0x50c3ff, 0.35);
      addCylinder(0.025, 0xe8f9ff);
      break;
    case "Mercy Heal Beam":
      addCylinder(0.055, 0xffe875, 0.38);
      addWave(0.06, 2.5, 0xffe16e);
      break;
    case "Mercy Boost Beam":
      addCylinder(0.05, 0x5fbeff, 0.45);
      addWave(0.07, 3, 0xc3ebff);
      break;
    case "Moira Orb Heal Beam":
    case "Moira Orb Damage Beam": {
      const isHeal = bone.beamType === "Moira Orb Heal Beam";
      const c = isHeal ? 0xf5d24b : 0xaa46dc;
      addCylinder(0.022, c, 0.9, perp.clone().multiplyScalar(0.04));
      addCylinder(0.022, c, 0.9, perp.clone().multiplyScalar(-0.04));
      const orb = new THREE.Mesh(
        new THREE.SphereGeometry(0.07, 10, 8),
        new THREE.MeshBasicMaterial({ color: c })
      );
      orb.position.copy(mid);
      attach(orb);
      break;
    }
    case "Moira Grasp Connected Beam":
      addCylinder(0.02, 0x5f1482);
      addWave(0.08, 4, 0xaf4be6);
      break;
    case "Moira Coalescence Beam":
      addCylinder(0.08, 0xfad24b, 0.45);
      addWave(0.06, 3, 0xa541dc);
      addCylinder(0.022, 0xffffff, 0.9);
      break;
    case "Orisa Halt Tendril Beam":
      addCylinder(0.025, 0x55d76e);
      for (const t of [0.25, 0.75]) {
        const node = new THREE.Mesh(
          new THREE.SphereGeometry(0.05, 8, 6),
          new THREE.MeshBasicMaterial({ color: 0x78f591 })
        );
        node.position.copy(from).lerp(to, t);
        attach(node);
      }
      break;
    case "Symmetra Projector Beam":
      addCylinder(0.068, 0x4bcdff, 0.35);
      addCylinder(0.018, 0xd7f5ff, 0.95, perp.clone().multiplyScalar(0.028));
      addCylinder(0.018, 0xd7f5ff, 0.95, perp.clone().multiplyScalar(-0.028));
      break;
    case "Symmetra Turret Beam": {
      addCylinder(0.022, 0x5adcff);
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.075, 0.014, 8, 14),
        new THREE.MeshBasicMaterial({ color: 0x8ae8ff })
      );
      ring.position.copy(mid);
      ring.quaternion.copy(orient);
      attach(ring);
      break;
    }
    case "Torbjörn Turret Sight Beam":
      addCylinder(0.012, 0xeb372d, 0.9);
      break;
    case "Winston Tesla Cannon Beam": {
      const pts = [from.clone()];
      for (let i = 1; i <= 5; i++) {
        pts.push(
          from
            .clone()
            .lerp(to, i / 6)
            .addScaledVector(perp, (i % 2 === 0 ? -1 : 1) * 0.1)
        );
      }
      pts.push(to.clone());
      attach(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(pts),
          new THREE.LineBasicMaterial({ color: 0x6eafff })
        )
      );
      break;
    }
    case "Zarya Particle Beam":
      addCylinder(0.085, 0xf573c3, 0.35);
      addCylinder(0.03, 0xffe6f5);
      break;
    case "Omnic Slicer Beam":
      addCylinder(0.03, 0xff5f37);
      for (const t of [0.3, 0.5, 0.7]) {
        const tick = new THREE.Mesh(
          new THREE.BoxGeometry(0.14, 0.025, 0.025),
          new THREE.MeshBasicMaterial({ color: 0xffd28c })
        );
        tick.position.copy(from).lerp(to, t);
        tick.quaternion.copy(orient);
        attach(tick);
      }
      break;
    default:
      addCylinder(0.045, hex);
      break;
  }
}
