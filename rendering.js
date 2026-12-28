function getEditorPalette() {
  return themeMode === "dark"
    ? { panel: "#171b24", text: "#eef2f7", muted: "#aab4c4", divider: "#3b4554", status: "#11151d" }
    : { panel: "#ebeff5", text: "#232834", muted: "#4b5566", divider: "#c5ccd6", status: "#232834" };
}

// Selected animation-panel submenu. Kept here because the panel renderer and input handler share it.
var animationPanelTab = "clips";
var animationPanelDropdown = null;
var animationPanelDropdownScroll = 0;
var tweenFrameCount = 1;

function drawButton(x, y, w, h, label, active, disabled = false) {
  const hovered =
    !disabled &&
    mouseX >= x &&
    mouseX <= x + w &&
    mouseY >= y &&
    mouseY <= y + h;

  // Brighten buttons on hover so the clickable area is easy to identify.
  stroke(disabled ? "#454b57" : active || hovered ? "#a6d5ff" : themeMode === "dark" ? "#5c6474" : "#9aa5b4");
  strokeWeight(hovered ? 2 : 1);
  fill(
    disabled ? (themeMode === "dark" ? "#343945" : "#d3dae4") : active ? "#2465a8" : hovered ? (themeMode === "dark" ? "#58677f" : "#c3d5e8") : (themeMode === "dark" ? "#424958" : "#dfe5ed")
  );
  rect(x, y, w, h, 6);

  noStroke();
  fill(disabled ? "#858c99" : themeMode === "dark" ? 255 : "#263142");
  textSize(12);
  textStyle(hovered ? BOLD : NORMAL);
  textAlign(CENTER, CENTER);
  text(label, x + w / 2, y + h / 2);
  textStyle(NORMAL);
  textAlign(LEFT, BASELINE);
}

function drawGrid() {
  // The grid is calculated from the visible world-space bounds rather than
  // the canvas dimensions, so it continues seamlessly while panning.
  const zoom = Math.max(zoom2D || 1, 0.0001);
  const left = (0 - pan2DX) / zoom;
  const right = (viewW - pan2DX) / zoom;
  const top = (62 - pan2DY) / zoom;
  const bottom = (height - 35 - pan2DY) / zoom;

  // Keep grid lines comfortably spaced on screen at every zoom level.
  // Spacing follows a 1-2-5 progression, anchored to the world origin.
  const targetWorldSpacing = 45 / zoom;
  const baseSpacing = 25;
  const magnitude = Math.pow(10, Math.floor(Math.log10(targetWorldSpacing / baseSpacing)));
  const normalized = targetWorldSpacing / (baseSpacing * magnitude);
  const niceMultiplier = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
  const gridSpacing = baseSpacing * magnitude * niceMultiplier;

  stroke(themeMode === "dark" ? 58 : 224);
  strokeWeight(1 / zoom);

  const firstGridX = Math.ceil((left - JOINT_ORIGIN_X) / gridSpacing);
  const lastGridX = Math.floor((right - JOINT_ORIGIN_X) / gridSpacing);
  for (let i = firstGridX; i <= lastGridX; i++) {
    const x = JOINT_ORIGIN_X + i * gridSpacing;
    line(x, top, x, bottom);
  }

  const firstGridY = Math.ceil((top - JOINT_ORIGIN_Y) / gridSpacing);
  const lastGridY = Math.floor((bottom - JOINT_ORIGIN_Y) / gridSpacing);
  for (let i = firstGridY; i <= lastGridY; i++) {
    const y = JOINT_ORIGIN_Y + i * gridSpacing;
    line(left, y, right, y);
  }

  // The world axes remain fixed at the origin and extend across the
  // currently visible area, regardless of camera pan or zoom.
  stroke(190, 75, 75);
  strokeWeight(2 / zoom);
  line(left, JOINT_ORIGIN_Y, right, JOINT_ORIGIN_Y);
  stroke(65, 145, 95);
  line(JOINT_ORIGIN_X, top, JOINT_ORIGIN_X, bottom);

  // Counter-scale labels so their text remains readable on screen.
  noStroke();
  fill(150, 65, 65);
  textSize(10 / zoom);
  textAlign(RIGHT, BOTTOM);
  const horizontalAxis = cameraView2D === "Side" ? "Z+" : cameraView2D === "Back" ? "X-" : "X+";
  text(horizontalAxis, right - 8 / zoom, JOINT_ORIGIN_Y - 5 / zoom);
  fill(45, 125, 75);
  textAlign(LEFT, TOP);
  text("Y+", JOINT_ORIGIN_X + 7 / zoom, top + 8 / zoom);
  textAlign(LEFT, BASELINE);
}

function getBeamColor(b) {
  const rgb = workshopColors[b.color] || workshopColors.Blue;
  return color(rgb[0], rgb[1], rgb[2]);
}

function drawUniqueBeam2D(b, a, c, beamColor) {
  const dx = c.x - a.x;
  const dy = c.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const midX = (a.x + c.x) / 2;
  const midY = (a.y + c.y) / 2;
  const angle = Math.atan2(dy, dx);

  const waveLine = (amp, freq, weight, col) => {
    stroke(col);
    strokeWeight(weight);
    noFill();
    beginShape();
    const steps = Math.max(8, Math.floor(len / 8));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const offset = Math.sin(t * Math.PI * 2 * freq) * amp;
      vertex(a.x + dx * t + nx * offset, a.y + dy * t + ny * offset);
    }
    endShape();
  };

  switch (b.beamType) {
    // --- Built-in ---
    case "Good Beam":
      stroke(beamColor);
      strokeWeight(5);
      line(a.x, a.y, c.x, c.y);
      noStroke();
      fill(beamColor);
      circle(a.x, a.y, 8);
      circle(c.x, c.y, 8);
      break;

    case "Bad Beam":
      stroke(beamColor);
      strokeWeight(5);
      drawingContext.setLineDash([8, 5]);
      line(a.x, a.y, c.x, c.y);
      drawingContext.setLineDash([]);
      stroke(255, 225, 225, 220);
      strokeWeight(1.5);
      line(a.x, a.y, c.x, c.y);
      break;

    case "Grapple Beam":
      stroke(65, 72, 84);
      strokeWeight(6);
      line(a.x, a.y, c.x, c.y);
      stroke(218, 224, 234);
      strokeWeight(2);
      drawingContext.setLineDash([4, 4]);
      line(a.x, a.y, c.x, c.y);
      drawingContext.setLineDash([]);
      break;

    // --- Workshop Extensions ---
    case "Brigitte Flail Chain Beam": {
      const links = Math.max(2, Math.floor(len / 13));
      stroke(155, 165, 180);
      strokeWeight(2.5);
      noFill();
      for (let i = 0; i < links; i++) {
        const t = (i + 0.5) / links;
        push();
        translate(a.x + dx * t, a.y + dy * t);
        rotate(angle);
        ellipse(0, 0, i % 2 === 0 ? 11 : 6, i % 2 === 0 ? 6 : 9);
        pop();
      }
      break;
    }

    case "Echo Focusing Beam":
      stroke(80, 195, 255, 130);
      strokeWeight(9);
      line(a.x, a.y, c.x, c.y);
      stroke(220, 248, 255);
      strokeWeight(2.5);
      line(a.x, a.y, c.x, c.y);
      break;

    case "Junkrat Trap Chain Beam": {
      stroke(55, 58, 64);
      strokeWeight(3);
      noFill();
      const links = Math.max(2, Math.floor(len / 11));
      for (let i = 0; i < links; i++) {
        const t = (i + 0.5) / links;
        push();
        translate(a.x + dx * t, a.y + dy * t);
        rotate(angle + (i % 2 === 0 ? 0.2 : -0.2));
        rectMode(CENTER);
        rect(0, 0, 9, 5, 1);
        pop();
      }
      break;
    }

    case "Mercy Heal Beam":
      waveLine(4, 2.5, 2, color(255, 225, 110));
      stroke(255, 238, 150, 160);
      strokeWeight(5);
      line(a.x, a.y, c.x, c.y);
      stroke(255, 255, 230);
      strokeWeight(1.5);
      line(a.x, a.y, c.x, c.y);
      break;

    case "Mercy Boost Beam":
      stroke(95, 190, 255, 180);
      strokeWeight(5);
      line(a.x, a.y, c.x, c.y);
      waveLine(5, 3, 2, color(195, 235, 255));
      break;

    case "Moira Orb Heal Beam":
      stroke(245, 210, 75, 170);
      strokeWeight(2.5);
      line(a.x + nx * 3, a.y + ny * 3, c.x + nx * 3, c.y + ny * 3);
      line(a.x - nx * 3, a.y - ny * 3, c.x - nx * 3, c.y - ny * 3);
      noStroke();
      fill(255, 235, 120);
      circle(midX, midY, 8);
      break;

    case "Moira Orb Damage Beam":
      stroke(170, 70, 220, 190);
      strokeWeight(2.5);
      line(a.x + nx * 3, a.y + ny * 3, c.x + nx * 3, c.y + ny * 3);
      line(a.x - nx * 3, a.y - ny * 3, c.x - nx * 3, c.y - ny * 3);
      noStroke();
      fill(130, 30, 185);
      circle(midX, midY, 8);
      break;

    case "Moira Grasp Connected Beam":
      waveLine(6, 4, 2.5, color(175, 75, 230));
      stroke(95, 20, 130, 180);
      strokeWeight(1.5);
      line(a.x, a.y, c.x, c.y);
      break;

    case "Moira Coalescence Beam":
      stroke(250, 210, 75, 190);
      strokeWeight(8);
      line(a.x, a.y, c.x, c.y);
      waveLine(4, 3, 3, color(165, 65, 220));
      stroke(255, 255, 255, 210);
      strokeWeight(1.5);
      line(a.x, a.y, c.x, c.y);
      break;

    case "Orisa Halt Tendril Beam":
      stroke(85, 215, 110);
      strokeWeight(2.5);
      drawingContext.setLineDash([6, 4]);
      line(a.x, a.y, c.x, c.y);
      drawingContext.setLineDash([]);
      noStroke();
      fill(120, 245, 145);
      circle(a.x + dx * 0.25, a.y + dy * 0.25, 5);
      circle(a.x + dx * 0.75, a.y + dy * 0.75, 5);
      break;

    case "Symmetra Projector Beam":
      stroke(75, 205, 255, 140);
      strokeWeight(7);
      line(a.x, a.y, c.x, c.y);
      stroke(215, 245, 255);
      strokeWeight(2);
      line(a.x + nx * 2, a.y + ny * 2, c.x + nx * 2, c.y + ny * 2);
      line(a.x - nx * 2, a.y - ny * 2, c.x - nx * 2, c.y - ny * 2);
      break;

    case "Symmetra Turret Beam":
      stroke(90, 220, 255);
      strokeWeight(2);
      line(a.x, a.y, c.x, c.y);
      noFill();
      strokeWeight(1.5);
      circle(midX, midY, 10);
      break;

    case "Torbjörn Turret Sight Beam":
      stroke(235, 55, 45);
      strokeWeight(1.5);
      drawingContext.setLineDash([10, 6]);
      line(a.x, a.y, c.x, c.y);
      drawingContext.setLineDash([]);
      noStroke();
      fill(255, 80, 65);
      circle(c.x, c.y, 5);
      break;

    case "Winston Tesla Cannon Beam":
      stroke(200, 190, 255, 180);
      strokeWeight(5);
      line(a.x, a.y, c.x, c.y);
      waveLine(5, 3, 2, color(195, 235, 255));
      break;

    case "Zarya Particle Beam":
      stroke(245, 115, 195, 150);
      strokeWeight(8);
      line(a.x, a.y, c.x, c.y);
      stroke(255, 230, 245);
      strokeWeight(2.5);
      line(a.x, a.y, c.x, c.y);
      break;

    case "Omnic Slicer Beam":
      stroke(255, 95, 55);
      strokeWeight(2.5);
      line(a.x, a.y, c.x, c.y);
      stroke(255, 210, 140);
      strokeWeight(1.5);
      for (const t of [0.3, 0.5, 0.7]) {
        const tx = a.x + dx * t;
        const ty = a.y + dy * t;
        line(tx - nx * 5, ty - ny * 5, tx + nx * 5, ty + ny * 5);
      }
      break;

    default:
      stroke(beamColor);
      strokeWeight(4);
      line(a.x, a.y, c.x, c.y);
      break;
  }
}

function drawCameraViewControls() {
  push();
  noStroke();
  fill(getEditorPalette().status);
  rect(0, 36, viewW, 26);
  const controlsStartX = Math.max(12, viewW - 222);
  ["Front", "Side", "Back"].forEach((label, index) => {
    drawButton(controlsStartX + index * 72, 39, 66, 20, label, cameraView2D === label);
  });
  pop();
}

function drawBones() {
  for (const b of bones) {
    const a = joints.find((j) => j.id === b.from);
    const c = joints.find((j) => j.id === b.to);
    if (!a || !c) continue;

    const isSelected = b.id === selectedBone;
    const beamColor = getBeamColor(b);
    const pa = getJoint2DScreenPosition(a);
    const pc = getJoint2DScreenPosition(c);
    const screenA = { ...a, x: pa.x, y: pa.y };
    const screenC = { ...c, x: pc.x, y: pc.y };

    push();
    strokeCap(ROUND);

    if (isSelected) {
      stroke(255, 158, 53);
      strokeWeight(12);
      line(pa.x, pa.y, pc.x, pc.y);
    }

    drawUniqueBeam2D(b, screenA, screenC, beamColor);
    pop();
  }
}

function drawEffects() {
  for (const effect of effects) {
    const point = getEffect2DScreenPosition(effect);
    if (!point) continue;
    const rgb = workshopColors[effect.color] || workshopColors.Blue;
    const effectColor = color(rgb[0], rgb[1], rgb[2]);
    const selected = selectedEffect === effect.id;
    const diameter = Math.max(10, Math.min(48, Number(effect.size || 1) * 18));
    push();
    stroke(selected ? "#ff9e35" : effectColor);
    strokeWeight(selected ? 3 : 2);
    noFill();
    switch (effect.effectType) {
      case "Sphere":
        fill(red(effectColor), green(effectColor), blue(effectColor), 55);
        circle(point.x, point.y, diameter * 1.15);
        noFill();
        ellipse(point.x, point.y, diameter * 1.15, diameter * 0.55);
        break;
      case "Light Shaft":
        line(point.x, point.y - diameter * 1.25, point.x, point.y + diameter * 1.25);
        line(point.x - diameter * 0.22, point.y - diameter, point.x - diameter * 0.22, point.y + diameter);
        line(point.x + diameter * 0.22, point.y - diameter, point.x + diameter * 0.22, point.y + diameter);
        break;
      case "Orb":
        fill(red(effectColor), green(effectColor), blue(effectColor), 100);
        circle(point.x, point.y, diameter);
        noFill();
        circle(point.x, point.y, diameter * 1.35);
        break;
      case "Ring":
        ellipse(point.x, point.y, diameter * 1.5, diameter * 1.5);
        ellipse(point.x, point.y, diameter * 0.85, diameter * 0.85);
        break;
      case "Cloud":
      case "Sparkles":
        // Keep both previews on the same stable rendering path for now.
        fill(red(effectColor), green(effectColor), blue(effectColor), 55);
        ellipse(point.x - diameter * 0.28, point.y, diameter * 0.85, diameter * 0.7);
        ellipse(point.x + diameter * 0.25, point.y - diameter * 0.08, diameter * 0.9, diameter * 0.75);
        ellipse(point.x, point.y - diameter * 0.28, diameter * 0.85, diameter * 0.8);
        break;
      case "Good Aura":
      case "Bad Aura":
        ellipse(point.x, point.y, diameter * 1.5, diameter * 1.5);
        arc(point.x, point.y, diameter * 1.9, diameter * 1.9, PI * 0.15, PI * 1.85);
        break;
    }
    if (selected) {
      noFill();
      stroke("#ff9e35");
      circle(point.x, point.y, diameter * 1.8);
      noStroke();
      fill(themeMode === "dark" ? "#ffffff" : "#202633");
      textSize(10);
      textAlign(CENTER, BOTTOM);
      text(effect.effectType, point.x, point.y - diameter);
      textAlign(LEFT, BASELINE);
    }
    pop();
  }
}

function drawJoints() {
  for (const joint of joints) {
    const selected = selectedJoint === joint.id;
    const connecting = connectStart === joint.id;
    const point = getJoint2DScreenPosition(joint);

    stroke(selected || connecting ? "#ff9e35" : "#ffffff");
    strokeWeight(selected || connecting ? 3 : 2);
    fill(selected ? "#ffb347" : "#3899e8");
    circle(point.x, point.y, selected ? 16 : 13);

    if (selected) {
      noStroke();
      fill(35, 40, 52);
      textSize(11);
      textAlign(CENTER);
      text(joint.name, point.x, point.y - 15);
      textAlign(LEFT);
    }
  }
}

function drawStatus() {
  noStroke();
  fill(getEditorPalette().status);
  rect(0, height - 35, viewW, 35);

  fill(themeMode === "dark" ? 255 : "#eef2f7");
  textSize(12);

  const j = getSelectedJoint();
  const b = getSelectedBone();

  let message =
    "Click a joint or bone to select it. Right-drag to pan.";

  if (statusMessage && frameCount < statusMessageUntil) {
    message = statusMessage;
  } else if (connectMode) {
    message = connectStart
      ? "Click another joint to connect the two."
      : "Select the first joint, then the second.";
  } else if (j) {
    message =
      "Joint: " +
      j.name +
      " | X: " +
      editorToWorkshopPosition(j.x, j.y, j.z).x.toFixed(2) +
      "m Y: " +
      editorToWorkshopPosition(j.x, j.y, j.z).y.toFixed(2) +
      "m Z: " +
      editorToWorkshopPosition(j.x, j.y, j.z).z.toFixed(2) +
      "m";
  } else if (b) {
    message = boneLabel(b) + " | " + b.beamType;
  }

  text(message, 14, height - 14);

  let saveLabel;
  let saveColor;
  if (characterIsDirty) {
    saveLabel = "● Unsaved changes";
    saveColor = "#ffb347";
  } else if (characterHasSavedCopy) {
    saveLabel = "● Saved";
    saveColor = "#75dfa0";
  } else {
    saveLabel = "● Not saved yet";
    saveColor = "#c3c9d4";
  }
  fill(saveColor);
  textAlign(RIGHT, BASELINE);
  text(saveLabel, viewW - 14, height - 14);
  textAlign(LEFT, BASELINE);
}

function drawStartScreen() {
  const palette = getEditorPalette();
  background(themeMode === "dark" ? "#11151d" : "#f5f6f8");
  noStroke();
  fill(palette.text);
  textAlign(CENTER, CENTER);
  textStyle(BOLD);
  textSize(30);
  text("Overwatch Model Creator", width / 2, 95);
  textStyle(NORMAL);
  textSize(15);
  fill(palette.muted);

  const cards = [
    {
      x: 95,
      title: "New File",
      subtitle: "Start with one unnamed joint",
      action: "blank",
    },
    {
      x: 435,
      title: "Example Model",
      subtitle: "Load the example model",
      action: "example",
    },
    {
      x: 775,
      title: "Import JSON",
      subtitle: "Open a saved character file",
      action: "import",
    },
  ];

  for (const card of cards) {
    fill(themeMode === "dark" ? "#202633" : "#ffffff");
    stroke(themeMode === "dark" ? "#495367" : "#cbd3df");
    strokeWeight(1.5);
    rect(card.x, 215, 230, 245, 12);

    noStroke();
    fill(themeMode === "dark" ? "#78beff" : "#2465a8");
    textSize(16);
    textStyle(BOLD);
    text(card.title, card.x + 115, 260);

    fill(palette.muted);
    textStyle(NORMAL);
    textSize(12);
    text(card.subtitle, card.x + 115, 292);

    drawStartCardPreview(card.action, card.x + 115, 365);

    const buttonX = card.x + 35;
    const buttonHovered =
      mouseX >= buttonX &&
      mouseX <= buttonX + 160 &&
      mouseY >= 410 &&
      mouseY <= 444;
    fill(buttonHovered ? "#347fc4" : "#2465a8");
    stroke(buttonHovered ? "#d0e9ff" : "#80bfff");
    strokeWeight(buttonHovered ? 2.5 : 1);
    rect(buttonX, 410, 160, 34, 7);
    noStroke();
    fill(255);
    textSize(13);
    textStyle(BOLD);
    text(
      card.action === "blank"
        ? "Create Blank"
        : card.action === "example"
        ? "Load Example"
        : "Choose File",
      card.x + 115,
      427
    );
  }

  textStyle(NORMAL);
  fill(palette.muted);
  textSize(11);
  if (hasQuickSave()) {
    const continueHovered =
      mouseX >= 435 && mouseX <= 665 && mouseY >= 475 && mouseY <= 517;
    fill(continueHovered ? "#58677f" : "#303848");
    stroke(continueHovered ? "#d0e9ff" : "#89a0bf");
    strokeWeight(continueHovered ? 2.5 : 1.5);
    rect(435, 475, 230, 42, 8);
    noStroke();
    fill(continueHovered ? "#ffffff" : "#78beff");
    textSize(14);
    textStyle(BOLD);
    text("Continue Quick Save", 550, 496);
  }

  textStyle(NORMAL);
  fill(palette.muted);
  textSize(11);
  text(
    "Saved characters use the Overwatch Model Creator JSON format.",
    width / 2,
    550
  );
  textAlign(LEFT, BASELINE);
}

function drawStartCardPreview(action, cx, cy) {
  push();
  translate(cx, cy);
  stroke(120, 190, 255);
  strokeWeight(5);
  strokeCap(ROUND);
  if (action === "blank") {
    noStroke();
    fill(255, 179, 71);
    circle(0, 0, 18);
  } else if (action === "import") {
    noStroke();
    fill(220, 230, 244);
    rect(-26, -31, 52, 62, 5);
    fill(48, 56, 72);
    rect(-15, -18, 30, 4, 2);
    rect(-15, -6, 30, 4, 2);
    rect(-15, 6, 22, 4, 2);
    textStyle(BOLD);
    textSize(15);
    textAlign(CENTER, CENTER);
    fill(36, 101, 168);
    text("{}", 0, 22);
  } else {
    line(0, -30, 0, -5);
    line(0, -5, 0, 22);
    line(0, 0, -25, 12);
    line(-25, 12, -34, 29);
    line(0, 0, 25, 12);
    line(25, 12, 34, 29);
    line(0, 22, -18, 45);
    line(-18, 45, -20, 59);
    line(0, 22, 18, 45);
    line(18, 45, 20, 59);
    noStroke();
    fill(120, 190, 255);
    circle(0, -43, 23);
  }
  pop();
}

function begin2DViewportTransform() {
  //console.log("begin2D");
  push();
  drawingContext.save();
  drawingContext.beginPath();
  drawingContext.rect(0, 62, viewW, height - 97);
  drawingContext.clip();
  translate(pan2DX, pan2DY);
  scale(zoom2D);
  //console.log(pan2DX, pan2DY);
}

function end2DViewportTransform() {
  //console.log("end2D");
  drawingContext.restore();
  pop();
}

function drawAnimationPanel() {
  // Keep the animation workspace visually separated into a header, tabs,
  // one focused content area, and a persistent playback footer.
  const palette = getEditorPalette();
  noStroke();
  fill(palette.panel);
  rect(panelX, 62, width - panelX, height - 62);

  const tabs = ["Clips", "Frames", "Settings", "Triggers"];
  const activeClip = getActiveAnimation();
  const clipIndex = animationClips.findIndex(
    (clip) => clip.id === activeAnimationId
  );
  const tab = animationPanelTab;

  fill(palette.text);
  textSize(18);
  textStyle(BOLD);
  text("Animation", panelX + 20, 91);
  textStyle(NORMAL);
  fill(palette.muted);
  textSize(10);
  text(activeClip ? activeClip.name : "No animation", panelX + 20, 109);

  tabs.forEach((label, i) => {
    drawButton(
      panelX + 20 + i * 68,
      122,
      64,
      29,
      label,
      tab === label.toLowerCase()
    );
  });
  stroke(palette.divider);
  strokeWeight(1);

  line(panelX + 20, 163, panelX + 290, 163);
  noStroke();

  const sectionTitle = (value) => {
    fill(palette.text);
    textSize(12);
    textStyle(BOLD);
    text(value, panelX + 20, 187);
    textStyle(NORMAL);
  };
  const helper = (value, y) => {
    fill(palette.muted);
    textSize(10);
    text(value, panelX + 20, y);
  };
  const selectedJ =
    typeof getSelectedJoint === "function" ? getSelectedJoint() : null;

  if (tab === "clips") {
    sectionTitle("ANIMATION CLIPS");
    const dropdownOpen = animationPanelDropdown === "clips";
    drawButton(
      panelX + 20,
      202,
      270,
      32,
      (activeClip ? activeClip.name : "Select animation") + "  ▼",
      false,
      animationIsPlaying
    );
    if (!dropdownOpen && activeClip) {
      const trigger = normalizeAnimationTrigger(activeClip.trigger, clipIndex);
      const triggerName =
        trigger.type === "default"
          ? "Default"
          : trigger.type === "builtin"
          ? trigger.condition
          : trigger.type === "custom"
          ? "Custom"
          : "None";
      const playbackNames = {
        loop: "Loop",
        once: "Once",
        onceThenIdle: "Once → Idle",
      };
      const details = [
        ["Frames", String(activeClip.keyframes.length)],
        [
          "Playback",
          playbackNames[getAnimationPlaybackMode(activeClip)] || "Loop",
        ],
        [
          "Frame duration",
          (activeClip.frameDurationMs || DEFAULT_KEYFRAME_DURATION_MS) + " ms",
        ],
        [
          "Priority",
          String(
            Number.isInteger(activeClip.priority) ? activeClip.priority : 0
          ) + " / 100",
        ],
        ["Interruptible", activeClip.interruptible === false ? "No" : "Yes"],
        ["Trigger", triggerName],
      ];
      details.forEach((item, i) => {
        const y = 256 + i * 25;
        fill(palette.muted);
        textSize(11);
        textStyle(BOLD);
        text(item[0], panelX + 22, y);
        textStyle(NORMAL);
        fill(palette.text);
        text(item[1], panelX + 125, y);
      });
      drawButton(panelX + 20, 414, 82, 30, "New", false, animationIsPlaying);
      drawButton(
        panelX + 110,
        414,
        88,
        30,
        "Rename",
        false,
        animationIsPlaying
      );
      drawButton(
        panelX + 206,
        414,
        84,
        30,
        "Delete",
        false,
        animationClips.length < 2 || animationIsPlaying
      );
    }
  } else if (tab === "frames") {
    sectionTitle("KEYFRAMES");
    drawButton(
      panelX + 20,
      200,
      270,
      32,
      "Record Pose",
      false,
      animationIsPlaying
    );

    const stripX = panelX + 20,
      stripY = 244,
      cellW = 46,
      cellGap = 7,
      visibleFrames = 5;
    const maxStart = Math.max(0, animationKeyframes.length - visibleFrames);
    timelineStartIndex = constrain(timelineStartIndex, 0, maxStart);
    const selectedFrame = getSelectedKeyframe();
    const selectedIndex = selectedFrame
      ? animationKeyframes.findIndex((f) => f.id === selectedFrame.id)
      : -1;
    const canTween =
      !animationIsPlaying &&
      selectedIndex >= 0 &&
      selectedIndex < animationKeyframes.length - 1;

    if (animationKeyframes.length === 0) {
      fill(120, 128, 142);
      textSize(12);
      text("No frames recorded yet.", panelX + 20, 268);
    } else {
      for (let slot = 0; slot < visibleFrames; slot++) {
        const index = timelineStartIndex + slot;
        if (index >= animationKeyframes.length) break;
        const frame = animationKeyframes[index];
        const x = stripX + slot * (cellW + cellGap);
        const selected = frame.id === selectedKeyframeId;
        stroke(selected ? "#2465a8" : "#c5ccd6");
        strokeWeight(selected ? 2 : 1);
        fill(selected ? "#2465a8" : "#ffffff");
        rect(x, stripY, cellW, 40, 5);
        noStroke();
        fill(selected ? 255 : "#303848");
        textAlign(CENTER, CENTER);
        textStyle(BOLD);
        textSize(13);
        text(String(index + 1), x + cellW / 2, stripY + 20);
        textAlign(LEFT, BASELINE);
      }
      helper(
        selectedFrame
          ? selectedFrame.name + "  |  " + selectedFrame.pose.length + " joints"
          : "No frame selected",
        296
      );
    }

    if (selectedJ) {
      const pos = editorToWorkshopPosition(
        selectedJ.x,
        selectedJ.y,
        selectedJ.z
      );
      helper(
        selectedJ.name +
          ": " +
          pos.x.toFixed(2) +
          "m, " +
          pos.y.toFixed(2) +
          "m, " +
          pos.z.toFixed(2) +
          "m",
        312
      );
    } else {
      helper("No joint selected", 312);
    }

    drawButton(
      panelX + 20,
      324,
      76,
      26,
      "◀ Prev",
      false,
      timelineStartIndex === 0
    );
    drawButton(
      panelX + 214,
      324,
      76,
      26,
      "Next ▶",
      false,
      timelineStartIndex >= maxStart
    );

    drawButton(
      panelX + 20,
      358,
      34,
      28,
      "−",
      false,
      !canTween || tweenFrameCount <= 1
    );
    fill(palette.text);
    textSize(11);
    textAlign(CENTER, CENTER);
    text("Tween: " + tweenFrameCount, panelX + 98, 372);
    textAlign(LEFT, BASELINE);
    drawButton(
      panelX + 142,
      358,
      34,
      28,
      "+",
      false,
      !canTween || tweenFrameCount >= 20
    );
    drawButton(panelX + 184, 358, 106, 28, "Insert Tween", false, !canTween);

    drawButton(
      panelX + 20,
      394,
      84,
      28,
      "Copy",
      false,
      !selectedFrame || animationIsPlaying
    );
    drawButton(
      panelX + 112,
      394,
      84,
      28,
      "Paste",
      false,
      !copiedKeyframeData || animationIsPlaying
    );
    drawButton(
      panelX + 204,
      394,
      86,
      28,
      "Duplicate",
      false,
      !selectedFrame || animationIsPlaying
    );

    drawButton(
      panelX + 20,
      430,
      126,
      28,
      "Apply Pose",
      false,
      !selectedKeyframeId
    );
    drawButton(
      panelX + 160,
      430,
      130,
      28,
      "Delete",
      false,
      !selectedKeyframeId
    );
  } else if (tab === "settings") {
    const duration =
      activeClip && Number.isFinite(activeClip.frameDurationMs)
        ? activeClip.frameDurationMs
        : DEFAULT_KEYFRAME_DURATION_MS;
    const frameCount =
      activeClip && Array.isArray(activeClip.keyframes)
        ? activeClip.keyframes.length
        : 0;
    const totalMs = frameCount * duration;
    const locked = !activeClip || animationIsPlaying;

    sectionTitle("PLAYBACK SETTINGS");
    fill(palette.muted);
    textSize(11);
    text("Playback mode", panelX + 20, 214);
    const labels = { loop: "Loop", once: "Once", onceThenIdle: "Once → Idle" };
    drawButton(
      panelX + 20,
      226,
      270,
      30,
      labels[getAnimationPlaybackMode(activeClip)],
      false,
      animationIsPlaying
    );

    drawButton(
      panelX + 20,
      298,
      126,
      30,
      "− 16 ms",
      false,
      locked || duration <= MIN_KEYFRAME_DURATION_MS
    );
    drawButton(
      panelX + 160,
      298,
      130,
      30,
      "+ 16 ms",
      false,
      locked || duration >= MAX_KEYFRAME_DURATION_MS
    );
    drawButton(
      panelX + 20,
      332,
      126,
      30,
      "− 1 ms",
      false,
      locked || duration <= MIN_KEYFRAME_DURATION_MS
    );
    drawButton(
      panelX + 160,
      332,
      130,
      30,
      "+ 1 ms",
      false,
      locked || duration >= MAX_KEYFRAME_DURATION_MS
    );

    fill(palette.muted);
    textSize(11);
    text("Frame duration: " + duration + " ms", panelX + 20, 382);
    text(
      "Total duration: " + totalMs + " ms (" + frameCount + " frames)",
      panelX + 20,
      402
    );
  } else if (tab === "triggers") {
    const trigger = activeClip
      ? normalizeAnimationTrigger(activeClip.trigger, clipIndex)
      : { type: "none" };
    const typeLabels = {
      none: "None",
      default: "Default",
      builtin: "Built-in",
      custom: "Custom",
    };
    const locked = !activeClip || animationIsPlaying;

    sectionTitle("ACTIVATION TRIGGER");
    fill(palette.muted);
    textSize(11);
    text(
      "Priority: " +
        (activeClip && Number.isInteger(activeClip.priority)
          ? activeClip.priority
          : 0) +
        " / 100",
      panelX + 20,
      208
    );
    drawButton(panelX + 20, 218, 126, 26, "Set Priority", false, locked);
    drawButton(
      panelX + 160,
      218,
      130,
      26,
      activeClip && activeClip.interruptible === false
        ? "Locked"
        : "Interruptible",
      false,
      locked
    );

    fill(palette.muted);
    textSize(11);
    text("Trigger type", panelX + 20, 264);
    drawButton(
      panelX + 20,
      274,
      270,
      28,
      typeLabels[trigger.type] + "  ▼",
      false,
      locked
    );
    if (trigger.type === "builtin") {
      fill(palette.muted);
      textSize(11);
      text("Built-in condition", panelX + 20, 320);
      drawButton(
        panelX + 20,
        330,
        270,
        28,
        trigger.condition + "  ▼",
        false,
        locked
      );
      if (["buttonHeld"].includes(trigger.condition)) {
        fill(palette.muted);
        textSize(11);
        text("Overwatch button", panelX + 20, 376);
        drawButton(
          panelX + 20,
          386,
          270,
          28,
          trigger.button + "  ▼",
          false,
          locked
        );
      } else if (trigger.condition === "usingAbility") {
        fill(palette.muted);
        textSize(11);
        text("Ability", panelX + 20, 434);
        drawButton(
          panelX + 20,
          386,
          270,
          28,
          trigger.ability + "  ▼",
          false,
          locked
        );
      }
    } else if (trigger.type === "custom") {
      fill(palette.muted);
      textSize(11);
      text("Workshop condition", panelX + 20, 320);
      drawButton(panelX + 20, 330, 270, 28, "Edit expression…", false, locked);
      helper(
        trigger.expression ||
          "Use && / || or variables (e.g. Event Player.X == True)",
        374
      );
    }
  }

  // Persistent playback controls stay in the same place on every tab.
  stroke(palette.divider);
  line(panelX + 20, 488, panelX + 290, 488);
  noStroke();
  drawButton(
    panelX + 20,
    510,
    130,
    34,
    animationIsPlaying ? "Pause" : "Play",
    animationIsPlaying,
    animationKeyframes.length < 2
  );
  drawButton(
    panelX + 160,
    510,
    130,
    34,
    "Stop",
    false,
    !animationPlaybackOriginalPose && !animationIsPlaying
  );
  helper(
    "Linear interpolation  |  " + (activeClip ? activeClip.name : "No clip"),
    566
  );

  // Dropdowns are drawn last so they sit above every other panel control.
  const drawScrollableDropdown = (
    key,
    options,
    selected,
    x,
    y,
    rowH,
    maxRows
  ) => {
    if (animationPanelDropdown !== key) return;
    const visible = Math.min(options.length, maxRows);
    const maxScroll = Math.max(0, options.length - visible);
    animationPanelDropdownScroll = constrain(
      animationPanelDropdownScroll,
      0,
      maxScroll
    );
    const top = y,
      bottom = y + visible * rowH;
    drawingContext.save();
    drawingContext.beginPath();
    drawingContext.rect(x, top, 270, visible * rowH);
    drawingContext.clip();
    options
      .slice(
        animationPanelDropdownScroll,
        animationPanelDropdownScroll + visible
      )
      .forEach((option, i) => {
        drawButton(
          x,
          y + i * rowH,
          270,
          rowH - 2,
          option.label,
          option.value === selected,
          false
        );
      });
    drawingContext.restore();
    if (maxScroll > 0) {
      fill(palette.text);
      textSize(9);
      textAlign(RIGHT, CENTER);
      text(
        animationPanelDropdownScroll +
          1 +
          "–" +
          Math.min(animationPanelDropdownScroll + visible, options.length) +
          " / " +
          options.length,
        x + 266,
        bottom + 9
      );
      textAlign(LEFT, BASELINE);
      drawButton(
        x + 218,
        bottom + 14,
        24,
        20,
        "▲",
        false,
        animationPanelDropdownScroll === 0
      );
      drawButton(
        x + 246,
        bottom + 14,
        24,
        20,
        "▼",
        false,
        animationPanelDropdownScroll >= maxScroll
      );
    }
  };
  if (animationPanelDropdown === "clips") {
    drawScrollableDropdown(
      "clips",
      animationClips.map((c) => ({ label: c.name, value: c.id })),
      activeAnimationId,
      panelX + 20,
      236,
      29,
      6
    );
  } else if (animationPanelDropdown === "triggerType") {
    const labels = {
      none: "None",
      default: "Default",
      builtin: "Built-in",
      custom: "Custom",
    };
    drawScrollableDropdown(
      "triggerType",
      Object.keys(labels).map((v) => ({ label: labels[v], value: v })),
      activeClip
        ? normalizeAnimationTrigger(activeClip.trigger, clipIndex).type
        : "none",
      panelX + 20,
      302,
      26,
      4
    );
  } else if (animationPanelDropdown === "triggerCondition" && activeClip) {
    const conditions = [
      "isMoving",
      "isJumping",
      "isCrouching",
      "isFiring",
      "isFiringSecondary",
      "isReloading",
      "isInAir",
      "isDead",
      "isMeleeing",
      "isUsingAbility1",
      "isUsingAbility2",
      "isUsingUltimate",
      "isEmoting",
      "buttonHeld",
    ];
    const current = normalizeAnimationTrigger(activeClip.trigger, clipIndex);
    drawScrollableDropdown(
      "triggerCondition",
      conditions.map((v) => ({ label: v, value: v })),
      current.condition,
      panelX + 20,
      358,
      24,
      4
    );
  } else if (animationPanelDropdown === "triggerButton" && activeClip) {
    const options = [
      "primaryFire",
      "secondaryFire",
      "jump",
      "crouch",
      "interact",
      "reload",
      "melee",
      "ability1",
      "ability2",
      "ultimate",
    ];
    const current = normalizeAnimationTrigger(activeClip.trigger, clipIndex);
    drawScrollableDropdown(
      "triggerButton",
      options.map((v) => ({ label: v, value: v })),
      current.button,
      panelX + 20,
      414,
      24,
      3
    );
  } else if (animationPanelDropdown === "triggerAbility" && activeClip) {
    const options = ["ability1", "ability2", "ultimate"];
    const current = normalizeAnimationTrigger(activeClip.trigger, clipIndex);
    drawScrollableDropdown(
      "triggerAbility",
      options.map((v) => ({ label: v, value: v })),
      current.ability,
      panelX + 20,
      414,
      24,
      3
    );
  }
}
