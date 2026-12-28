// References to the p5.js DOM controls.
let canvas;
let jointSelect;
let boneSelect;
let nameInput;
let xInput;
let yInput;
let zInput;
let beamTypeSelect;
let colorSelect;
let effectSelect;
let effectTypeSelect;
let effectJointSelect;
let effectColorSelect;
let effectSizeInput;
let effectOffsetXInput;
let effectOffsetYInput;
let effectOffsetZInput;
let extensionCheckbox;
let propertiesTab = "joint";
let propertiesControlsVisible = true;

function createPropertiesControls() {

  jointSelect = createSelect();
  jointSelect.changed(() => {
    propertiesTab = "joint";
    selectedJoint = jointSelect.value() || null;
    selectedBone = null;
    syncProperties();
  });

  boneSelect = createSelect();
  boneSelect.changed(() => {
    propertiesTab = "bone";
    selectedBone = boneSelect.value() || null;
    selectedJoint = null;
    syncProperties();
  });

  nameInput = createInput("");
  nameInput.elt.addEventListener("focus", () => beginHistoryAction());
  nameInput.elt.addEventListener("blur", () => commitHistoryAction());
  nameInput.input(() => {
    const j = getSelectedJoint();
    if (!j) return;

    const newName = nameInput.value().trim();

    if (newName !== j.name) characterIsDirty = true;
    if (newName) {
      j.name = newName;
      refreshJointSelect();
      jointSelect.value(j.id);
    }
  });

  xInput = createInput("", "number");
  xInput.elt.addEventListener("focus", () => beginHistoryAction());
  xInput.elt.addEventListener("blur", () => commitHistoryAction());
  xInput.input(() => {
    const j = getSelectedJoint();
    const value = Number(xInput.value());

    if (j && xInput.value() !== "" && Number.isFinite(value)) {
      const nextX = constrainJointXTo2DView(workshopToEditorPosition(value, 0, 0).x);
      if (j.x !== nextX) characterIsDirty = true;
      j.x = nextX;
    }
  });

  yInput = createInput("", "number");
  yInput.elt.addEventListener("focus", () => beginHistoryAction());
  yInput.elt.addEventListener("blur", () => commitHistoryAction());
  yInput.input(() => {
    const j = getSelectedJoint();
    const value = Number(yInput.value());

    if (j && yInput.value() !== "" && Number.isFinite(value)) {
      const current = editorToWorkshopPosition(j.x, j.y, j.z);
      const editorPosition = workshopToEditorPosition(current.x, value, current.z);
      const nextY = constrainJointYTo2DView(editorPosition.y, canvasH);
      if (j.y !== nextY) characterIsDirty = true;
      j.y = nextY;
    }
  });

  zInput = createInput("", "number");
  zInput.elt.addEventListener("focus", () => beginHistoryAction());
  zInput.elt.addEventListener("blur", () => commitHistoryAction());
  zInput.input(() => {
    const j = getSelectedJoint();
    const value = Number(zInput.value());
    if (j && zInput.value() !== "" && Number.isFinite(value)) {
      const nextZ = value * WORKSHOP_UNITS_PER_METRE;
      if ((Number.isFinite(j.z) ? j.z : 0) !== nextZ) characterIsDirty = true;
      j.z = nextZ;
    }
  });

  beamTypeSelect = createSelect();
  beamTypeSelect.changed(() => {
    const b = getSelectedBone();
    if (!b) return;

    if (b.beamType !== beamTypeSelect.value()) {
      beginHistoryAction();
      b.beamType = beamTypeSelect.value();
      commitHistoryAction();
    }

    // Only Good Beam and Bad Beam accept a colour.
    updateColorControl();
  });

  colorSelect = createSelect();
  colorSelect.changed(() => {
    const b = getSelectedBone();
    if (b && b.color !== colorSelect.value()) {
      beginHistoryAction();
      b.color = colorSelect.value();
      commitHistoryAction();
    }
  });

  effectSelect = createSelect();
  effectSelect.changed(() => {
    propertiesTab = "effect";
    selectedEffect = effectSelect.value() || null;
    selectedJoint = null;
    selectedBone = null;
    syncProperties();
  });

  effectTypeSelect = createSelect();
  BASIC_EFFECT_TYPES.forEach((type) => effectTypeSelect.option(type, type));
  effectTypeSelect.changed(() => updateSelectedEffectProperty("effectType", effectTypeSelect.value()));

  effectJointSelect = createSelect();
  effectJointSelect.changed(() => updateSelectedEffectProperty("jointId", effectJointSelect.value()));

  effectColorSelect = createSelect();
  workshopColorNames.forEach((color) => effectColorSelect.option(color, color));
  effectColorSelect.changed(() => updateSelectedEffectProperty("color", effectColorSelect.value()));

  effectSizeInput = createInput("1", "number");
  effectSizeInput.elt.min = "0.01";
  effectSizeInput.elt.step = "0.1";
  effectSizeInput.elt.addEventListener("focus", () => beginHistoryAction());
  effectSizeInput.elt.addEventListener("blur", () => commitHistoryAction());
  effectSizeInput.input(() => {
    const effect = getSelectedEffect();
    const value = Number(effectSizeInput.value());
    if (effect && Number.isFinite(value) && value > 0) {
      if (effect.size !== value) characterIsDirty = true;
      effect.size = value;
    }
  });

  // Offsets are displayed in Workshop metres, matching the joint position
  // controls. Internally they remain editor-space units.
  const createEffectOffsetInput = (axis) => {
    const input = createInput("0", "number");
    input.elt.step = "0.01";
    input.elt.addEventListener("focus", () => beginHistoryAction());
    input.elt.addEventListener("blur", () => commitHistoryAction());
    input.input(() => {
      const effect = getSelectedEffect();
      const value = Number(input.value());
      if (!effect || input.value() === "" || !Number.isFinite(value)) return;
      if (!effect.offset) effect.offset = { x: 0, y: 0, z: 0 };
      const direction = axis === "y" ? -1 : 1;
      const nextValue = value * WORKSHOP_UNITS_PER_METRE * direction;
      if ((effect.offset[axis] || 0) !== nextValue) characterIsDirty = true;
      effect.offset[axis] = nextValue;
    });
    return input;
  };
  effectOffsetXInput = createEffectOffsetInput("x");
  effectOffsetYInput = createEffectOffsetInput("y");
  effectOffsetZInput = createEffectOffsetInput("z");

  extensionCheckbox = createCheckbox("Enable Workshop Extensions", false);
  extensionCheckbox.hide();

  extensionCheckbox.changed(() => {
    const b = getSelectedBone();
    // The checkbox has already toggled by the time changed() fires, so record
    // the previous setting explicitly in the pre-change snapshot.
    beginHistoryAction({ extensionsEnabled: !extensionsEnabled() });
    if (!extensionsEnabled() && b && extensionBeamTypes.includes(b.beamType)) {
      b.beamType = "Good Beam";
    }

    rebuildBeamTypeOptions();
    syncProperties();
    commitHistoryAction();
  });

  styleInput(jointSelect, 270);
  styleInput(boneSelect, 270);
  styleInput(nameInput, 270);
  styleInput(xInput, 70);
  styleInput(yInput, 70);
  styleInput(zInput, 70);
  styleInput(beamTypeSelect, 270);
  styleInput(colorSelect, 270);
  styleInput(effectSelect, 270);
  styleInput(effectTypeSelect, 270);
  styleInput(effectJointSelect, 270);
  styleInput(effectColorSelect, 170);
  styleInput(effectSizeInput, 90);
  styleInput(effectOffsetXInput, 70);
  styleInput(effectOffsetYInput, 70);
  styleInput(effectOffsetZInput, 70);
}

function styleInput(element, width) {
  element.size(width, 28);
  element.style("font-size", "13px");
  element.style("box-sizing", "border-box");
  element.style("border", "1px solid var(--control-border)");
  element.style("border-radius", "5px");
  element.style("padding", "4px 7px");
  element.style("background", "var(--control-bg)");
  element.style("color", "var(--text-primary)");
}

function refreshEditorInputTheme() {
  [jointSelect, boneSelect, nameInput, xInput, yInput, zInput, beamTypeSelect, colorSelect, effectSelect, effectTypeSelect, effectJointSelect, effectColorSelect, effectSizeInput, effectOffsetXInput, effectOffsetYInput, effectOffsetZInput].forEach((element) => {
    if (element) {
      element.style("border", "1px solid var(--control-border)");
      element.style("background", "var(--control-bg)");
      element.style("color", "var(--text-primary)");
    }
  });
}

function setPropertiesTab(tab) {
  propertiesTab = tab;
  positionControls();
}

function setPropertiesControlsVisible(visible) {
  propertiesControlsVisible = !!visible;
  positionControls();
}

function positionControls() {
  if (!canvas) return;
  const rect = canvas.elt.getBoundingClientRect();
  const left = rect.left + window.scrollX;
  const top = rect.top + window.scrollY;
  const x = left + panelX + 20;
  const y = top;


  const controls = [jointSelect, nameInput, xInput, yInput, zInput, boneSelect, beamTypeSelect, colorSelect,
    effectSelect, effectTypeSelect, effectJointSelect, effectColorSelect, effectSizeInput, effectOffsetXInput, effectOffsetYInput, effectOffsetZInput];
  controls.forEach((control) => control && control.hide());
  if (!propertiesControlsVisible) return;

  if (propertiesTab === "joint") {
    jointSelect.position(x, y + 210); jointSelect.show();
    nameInput.position(x, y + 268); nameInput.show();
    xInput.position(x, y + 330); xInput.show();
    yInput.position(x + 80, y + 330); yInput.show();
    zInput.position(x + 160, y + 330); zInput.show();
  } else if (propertiesTab === "bone") {
    boneSelect.position(x, y + 210); boneSelect.show();
    beamTypeSelect.position(x, y + 268); beamTypeSelect.show();
    colorSelect.position(x, y + 326); colorSelect.show();
  } else {
    effectSelect.position(x, y + 210); effectSelect.show();
    effectTypeSelect.position(x, y + 268); effectTypeSelect.show();
    effectJointSelect.position(x, y + 326); effectJointSelect.show();
    effectColorSelect.position(x, y + 384); effectColorSelect.show();
    effectSizeInput.position(x + 180, y + 384); effectSizeInput.show();
    effectOffsetXInput.position(x, y + 442); effectOffsetXInput.show();
    effectOffsetYInput.position(x + 80, y + 442); effectOffsetYInput.show();
    effectOffsetZInput.position(x + 160, y + 442); effectOffsetZInput.show();
  }
}

function windowResized() {
  positionControls();
}

function extensionsEnabled() {
  return extensionCheckbox.checked();
}

function refreshJointSelect() {
  jointSelect.elt.innerHTML = "";
  jointSelect.option("— No joint selected —", "");

  for (const j of joints) {
    jointSelect.option(jointLabel(j), j.id);
  }

  jointSelect.value(
    selectedJoint && joints.some((j) => j.id === selectedJoint)
      ? selectedJoint
      : ""
  );
}

function refreshBoneSelect() {
  boneSelect.elt.innerHTML = "";
  boneSelect.option("— No bone selected —", "");

  for (const b of bones) {
    boneSelect.option(boneLabel(b), b.id);
  }

  boneSelect.value(
    selectedBone && bones.some((b) => b.id === selectedBone)
      ? selectedBone
      : ""
  );
}

function refreshEffectSelect() {
  if (!effectSelect) return;
  effectSelect.elt.innerHTML = "";
  effectSelect.option("— No effect selected —", "");
  effects.forEach((effect) => effectSelect.option(effectLabel(effect), effect.id));
  effectSelect.value(selectedEffect && effects.some((effect) => effect.id === selectedEffect) ? selectedEffect : "");
}

function refreshEffectJointOptions() {
  if (!effectJointSelect) return;
  effectJointSelect.elt.innerHTML = "";
  joints.forEach((joint) => effectJointSelect.option(jointLabel(joint), joint.id));
}

function updateSelectedEffectProperty(property, value) {
  const effect = getSelectedEffect();
  if (!effect || !value) return;
  if (effect[property] === value) return;
  beginHistoryAction();
  effect[property] = property === "jointId" ? value : value;
  commitHistoryAction();
  refreshEffectSelect();
  effectSelect.value(effect.id);
}

function rebuildBeamTypeOptions() {
  const previous = getSelectedBone();
  const previousType = previous ? previous.beamType : "Good Beam";

  beamTypeSelect.elt.innerHTML = "";

  const types = extensionsEnabled()
    ? standardBeamTypes.concat(extensionBeamTypes)
    : standardBeamTypes;

  for (const type of types) {
    beamTypeSelect.option(type, type);
  }

  beamTypeSelect.value(
    types.includes(previousType) ? previousType : "Good Beam"
  );

  updateColorControl();
}

function updateColorControl() {
  const b = getSelectedBone();
  const type = b ? b.beamType : beamTypeSelect.value();
  const supportsColor = type === "Good Beam" || type === "Bad Beam";

  colorSelect.elt.innerHTML = "";

  for (const color of workshopColorNames) {
    colorSelect.option(color, color);
  }

  colorSelect.value(b ? b.color : "Blue");
  colorSelect.elt.disabled = !supportsColor || !b;
}

function updateJointPositionInputs(joint) {
  if (!joint) return;
  const workshopPosition = editorToWorkshopPosition(joint.x, joint.y, joint.z);
  xInput.value(workshopPosition.x.toFixed(2));
  yInput.value(workshopPosition.y.toFixed(2));
  zInput.value(workshopPosition.z.toFixed(2));
}

function syncProperties() {
  const j = getSelectedJoint();
  const b = getSelectedBone();
  if (selectedEffect) propertiesTab = "effect";
  else if (selectedBone) propertiesTab = "bone";
  else if (selectedJoint) propertiesTab = "joint";

  nameInput.value(j ? j.name : "");
  if (j) updateJointPositionInputs(j);
  else {
    xInput.value("");
    yInput.value("");
    zInput.value("");
  }

  refreshJointSelect();
  refreshBoneSelect();

  jointSelect.value(j ? j.id : "");
  boneSelect.value(b ? b.id : "");

  rebuildBeamTypeOptions();

  if (b) {
    beamTypeSelect.value(b.beamType);
    colorSelect.value(b.color);
  }

  updateColorControl();

  refreshEffectSelect();
  refreshEffectJointOptions();
  const effect = getSelectedEffect();
  effectTypeSelect.value(effect ? effect.effectType : "Sphere");
  effectJointSelect.value(effect ? effect.jointId : (joints[0] ? joints[0].id : ""));
  effectColorSelect.value(effect ? effect.color : "Blue");
  effectSizeInput.value(effect ? String(effect.size) : "1");
  const offset = effect && effect.offset ? effect.offset : { x: 0, y: 0, z: 0 };
  effectOffsetXInput.value(((offset.x || 0) / WORKSHOP_UNITS_PER_METRE).toFixed(2));
  effectOffsetYInput.value((-(offset.y || 0) / WORKSHOP_UNITS_PER_METRE).toFixed(2));
  effectOffsetZInput.value(((offset.z || 0) / WORKSHOP_UNITS_PER_METRE).toFixed(2));
  [effectSelect, effectTypeSelect, effectJointSelect, effectColorSelect, effectSizeInput, effectOffsetXInput, effectOffsetYInput, effectOffsetZInput].forEach((control) => {
    if (control) control.elt.disabled = !effect && control !== effectSelect;
  });
}


function drawPropertiesPanel() {
  const palette = getEditorPalette();
  noStroke();
  fill(palette.panel);
  rect(panelX, 62, width - panelX, height - 62);

  const tabs = ["Joint", "Bone", "Effect"];
  const selected = getSelectedEffect() || getSelectedBone() || getSelectedJoint();
  const selectedName = selected ? (selected.name || selected.effectType || "Selected item") : "No selection";

  fill(palette.text);
  textSize(18);
  textStyle(BOLD);
  text("Character", panelX + 20, 91);
  textStyle(NORMAL);
  fill(palette.muted);
  textSize(10);
  text(selectedName, panelX + 20, 109);

  tabs.forEach((label, i) => {
    drawButton(panelX + 20 + i * 68, 122, 64, 29, label, propertiesTab === label.toLowerCase());
  });
  stroke(palette.divider);
  strokeWeight(1);
  line(panelX + 20, 163, panelX + 290, 163);
  noStroke();

  fill(palette.text);
  textSize(12);
  textStyle(BOLD);
  text(propertiesTab === "joint" ? "JOINT SETTINGS" : propertiesTab === "bone" ? "BONE SETTINGS" : "EFFECT SETTINGS", panelX + 20, 187);
  textStyle(NORMAL);
  fill(palette.muted);
  textSize(11);

  if (propertiesTab === "joint") {
    text("Select joint", panelX + 20, 202);
    text("Name", panelX + 20, 260);
    text("X", panelX + 20, 322);
    text("Y", panelX + 100, 322);
    text("Z", panelX + 180, 322);
  } else if (propertiesTab === "bone") {
    text("Select bone", panelX + 20, 202);
    text("Beam type", panelX + 20, 260);
    text("Colour", panelX + 20, 318);
  } else {
    text("Select effect", panelX + 20, 202);
    text("Effect type", panelX + 20, 260);
    text("Attached joint", panelX + 20, 318);
    text("Colour", panelX + 20, 376);
    text("Size", panelX + 180, 376);
    text("Offset (m)", panelX + 20, 420);
    text("X", panelX + 20, 434);
    text("Y", panelX + 100, 434);
    text("Z", panelX + 180, 434);
  }
}
