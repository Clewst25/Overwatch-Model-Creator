// Main p5.js lifecycle and mouse interaction handlers.
p5.disableFriendlyErrors = true;
let currentScreen = "start"; // "start" or "editor"
let characterIsDirty = false;
let characterHasSavedCopy = false;
let viewportMode = "2D";
let statusMessageUntil = 0;
let jsonFileInput;
let pan2DX = 0;
let pan2DY = 0;
let zoom2D = 1;
const MIN_ZOOM_2D = 0.25;
const MAX_ZOOM_2D = 4;
let panning2D = false;
let pan2DLastX = 0;
let pan2DLastY = 0;
let cameraView2D = "Front";
let themeMode = "light";

function setup() {
  //console.log("before createCanvas", canvasW, canvasH);
  try { themeMode = localStorage.getItem("stickmanCreatorTheme") === "dark" ? "dark" : "light"; } catch (error) {}
  canvas = createCanvas(canvasW, canvasH);
  // Prevent browser gestures from stealing right/middle-button viewport drags.
  canvas.elt.addEventListener("contextmenu", (event) => event.preventDefault());
  canvas.elt.addEventListener("auxclick", (event) => {
    if (event.button === 1) event.preventDefault();
  });
  //console.log("after createCanvas", canvas);
  textFont("Arial");
  init3DViewport();

  Toolbar.init((action) => {
    runToolbarMenuAction(action); // Or paste your existing switch(item) block here
  });

  createPropertiesControls();
  createJsonFileInput();
  createWorkshopExportControls();
  setEditorControlsVisible(false);
  positionControls();
  applyEditorTheme();
}

function applyEditorTheme() {
  const dark = themeMode === "dark";
  document.documentElement.dataset.theme = themeMode;
  try { localStorage.setItem("stickmanCreatorTheme", themeMode); } catch (error) {}
  if (typeof apply3DTheme === "function") apply3DTheme();
  if (typeof refreshEditorInputTheme === "function") refreshEditorInputTheme();
  if (typeof Toolbar !== "undefined" && Toolbar.syncState) Toolbar.syncState();
}

function toggleEditorTheme() {
  themeMode = themeMode === "dark" ? "light" : "dark";
  applyEditorTheme();
}

function draw() {
  //console.log("draw frame", frameCount, currentScreen);
  background(themeMode === "dark" ? 23 : 245);

  if (currentScreen === "start") {
    drawStartScreen();
    return;
  }

  updateAnimationPlayback();
  if (viewportMode === "3D") {
    draw3DViewport();
  } else {
    // Apply the 2D camera offset to every viewport element, while keeping
    // the toolbar/status UI in screen space.
    begin2DViewportTransform();
    drawGrid();
    drawBones();
    drawEffects();
    drawJoints();
    end2DViewportTransform();
  }
  if (viewportMode === "2D") drawCameraViewControls();
  drawStatus();
  if (workspaceMode === "animation") {
    drawAnimationPanel();
  } else {
    drawPropertiesPanel();
  }
  positionControls();
}

function runToolbarMenuAction(item) {
  switch (item) {
    case "Add Joint": {
      beginHistoryAction();
      const j = addJointAt(
        "Joint " + nextJointId,
        JOINT_ORIGIN_X,
        JOINT_ORIGIN_Y
      );
      characterIsDirty = true;
      selectedJoint = j.id;
      selectedBone = null;
      connectMode = false;
      connectStart = null;
      refreshJointSelect();
      refreshBoneSelect();
      syncProperties();
      commitHistoryAction();
      nameInput.elt.focus();
      nameInput.elt.select();
      break;
    }
    case "Add Effect": {
      const joint = getSelectedJoint() || joints[0];
      if (!joint) {
        statusMessage = "Create a joint before adding an effect.";
        statusMessageUntil = frameCount + 150;
        break;
      }
      beginHistoryAction();
      const effect = addEffect(joint.id, "Sphere");
      if (effect) {
        selectedEffect = effect.id;
        selectedJoint = null;
        selectedBone = null;
        connectMode = false;
        connectStart = null;
        refreshEffectSelect();
        syncProperties();
        commitHistoryAction();
        statusMessage = "Effect created. Edit its settings in the Properties panel.";
        statusMessageUntil = frameCount + 180;
      } else {
        cancelHistoryAction();
      }
      break;
    }
    case "Connect Bones":
      connectMode = !connectMode;
      connectStart = null;
      dragging = false;
      break;
    case "Delete Selected":
      deleteSelected();
      break;
    case "Reset Character":
      createCharacter();
      characterIsDirty = true;
      break;
    case "Undo":
      undoAction();
      break;
    case "Redo":
      redoAction();
      break;
    case "Save JSON":
      saveCharacter();
      break;
    case "Quick Save":
      quickSaveCharacter();
      break;
    case "Switch 2D / 3D":
      toggleViewportMode();
      break;
    case "Full Workshop Export":
      openWorkshopExport();
      break;
    case "Character Editor":
    case "Animation Editor":
      workspaceMode = item === "Animation Editor" ? "animation" : "edit";
      setEditorControlsVisible(workspaceMode === "edit");
      statusMessage =
        workspaceMode === "animation"
          ? "Animation workspace opened."
          : "Character editing workspace opened.";
      statusMessageUntil = frameCount + 120;
      break;
    case "Exit":
      returnToStartScreen();
      break;
  }
}

function isToolbarPointerEvent(event) {
  // The HTML toolbar is layered over the p5 canvas. p5's global mouse
  // callbacks can still receive bubbled events from toolbar dropdowns, so
  // never let those events enter viewport hit-testing.
  if (!event) return false;
  const path = typeof event.composedPath === "function" ? event.composedPath() : [];
  if (path.some((node) => node && node.id === "app-toolbar")) return true;
  return Boolean(event.target && typeof event.target.closest === "function" && event.target.closest("#app-toolbar"));
}

function mousePressed(event) {
  if (isToolbarPointerEvent(event)) return;

  if (currentScreen === "start") {
    handleStartScreenClick(mouseX, mouseY);
    return;
  }

  if (workspaceMode === "animation" && mouseX >= panelX) {
    handleAnimationPanelClick(mouseX, mouseY);
    return;
  }
  if (workspaceMode === "edit" && mouseX >= panelX) {
    handlePropertiesPanelClick(mouseX, mouseY);
    return;
  }

  if (viewportMode === "3D") {
    return;
  }

  const viewControlsStartX = Math.max(12, viewW - 222);
  if (mouseY >= 36 && mouseY < 62 && mouseX >= viewControlsStartX && mouseX < viewControlsStartX + 210) {
    const viewIndex = Math.floor((mouseX - viewControlsStartX) / 72);
    cameraView2D = ["Front", "Side", "Back"][constrain(viewIndex, 0, 2)];
    return;
  }

  if (mouseX >= viewW || mouseY < 62 || mouseY >= height - 35) {
    return;
  }

  const worldX = (mouseX - pan2DX) / zoom2D;
  const worldY = (mouseY - pan2DY) / zoom2D;
  const isPanGesture = mouseButton.right;

  if (isPanGesture) {
    panning2D = true;
    pan2DLastX = mouseX;
    pan2DLastY = mouseY;
    dragging = false;
    return;
  }

  const joint = findJointAt(worldX, worldY);

  if (joint) {
    selectedJoint = joint.id;
    selectedBone = null;
    selectedEffect = null;

    if (connectMode) {
      if (connectStart === null) {
        connectStart = joint.id;
      } else if (connectStart !== joint.id) {
        beginHistoryAction();
        const newBone = addBone(connectStart, joint.id);

        if (newBone) {
          characterIsDirty = true;
          selectedBone = newBone.id;
          selectedJoint = null;
          statusMessage = "Bone created.";
          statusMessageUntil = frameCount + 180;

          // End 2D connection mode only after a bone was successfully added.
          // Do this as the final state update for the successful action so the
          // toolbar and the next click both return to normal selection mode.
          connectStart = null;
          connectMode = false;
          dragging = false;
          commitHistoryAction();
        } else {
          cancelHistoryAction();
          connectStart = null;
          statusMessage = "Those joints are already connected.";
          statusMessageUntil = frameCount + 180;
        }
      } else {
        // Clicking the starting joint again cancels the pending connection.
        connectStart = null;
        statusMessage = "Bone connection cancelled.";
        statusMessageUntil = frameCount + 120;
      }
    } else {
      dragging = true;
      beginHistoryAction();
    }

    refreshBoneSelect();
    syncProperties();
    return;
  }

  // Joint markers take priority when an effect is attached at the same point.
  // Effects remain selectable when their offset places them away from the joint.
  const effect = findEffectAt(worldX, worldY);
  if (effect) {
    selectedEffect = effect.id;
    selectedJoint = null;
    selectedBone = null;
    dragging = false;
    syncProperties();
    return;
  }

  const bone = findBoneAt(worldX, worldY);

  if (bone) {
    selectedBone = bone.id;
    selectedJoint = null;
    selectedEffect = null;
    dragging = false;
    syncProperties();
  } else {
    selectedJoint = null;
    selectedBone = null;
    selectedEffect = null;
    dragging = false;
    syncProperties();
  }
}

function mouseDragged(event) {
  if (isToolbarPointerEvent(event)) return;
  // Ignore global p5 drag callbacks while the overlaid Three.js viewport owns input.
  if (viewportMode === "3D") return;
  if (panning2D) {
    pan2DX += mouseX - pan2DLastX;
    pan2DY += mouseY - pan2DLastY;
    pan2DLastX = mouseX;
    pan2DLastY = mouseY;
    return;
  }
  if (!dragging || connectMode || !selectedJoint) return;

  const j = getSelectedJoint();
  if (!j) return;

  const oldX = j.x;
  const oldY = j.y;
  const oldZ = j.z;
  const viewX = (mouseX - pan2DX) / zoom2D;
  if (cameraView2D === "Side") {
    j.z = viewX - JOINT_ORIGIN_X;
  } else if (cameraView2D === "Back") {
    j.x = JOINT_ORIGIN_X - (viewX - JOINT_ORIGIN_X);
  } else {
    j.x = viewX;
  }
  j.y = (mouseY - pan2DY) / zoom2D;
  if (j.x !== oldX || j.y !== oldY || j.z !== oldZ) {
    characterIsDirty = true;
    updateJointPositionInputs(j);
  }
}

function mouseReleased() {
  const finished2DDrag = dragging;
  dragging = false;
  panning2D = false;
  // Do not commit property-field edits here: adding a joint focuses its name
  // input before the mouse is released, and that edit should remain grouped
  // until the field actually loses focus.
  if (finished2DDrag) commitHistoryAction();
}

function keyPressed(event) {
  const target = event && event.target;
  const isEditingText = target && (
    target.isContentEditable ||
    ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)
  );

  if (
    currentScreen === "editor" &&
    workspaceMode === "edit" &&
    !isEditingText &&
    event &&
    (event.key === "Delete" || event.key === "Backspace")
  ) {
    deleteSelected();
    event.preventDefault();
    return false;
  }

  if (
    currentScreen === "editor" &&
    viewportMode === "2D" &&
    event &&
    (event.code === "Space" || event.key === " ")
  ) {
    // Space is a viewport modifier; don't let the browser scroll the page.
    event.preventDefault();
  }

  if (currentScreen !== "editor" || !event || !(event.ctrlKey || event.metaKey))
    return;
  const key = String(event.key || "").toLowerCase();
  if (key === "z" && event.shiftKey) {
    redoAction();
    return false;
  }
  if (key === "z") {
    undoAction();
    return false;
  }
  if (key === "y") {
    redoAction();
    return false;
  }
}

function handleStartScreenClick(x, y) {
  if (hasQuickSave() && y >= 475 && y <= 517 && x >= 435 && x <= 665) {
    loadQuickSavedCharacter();
    return;
  }
  if (y < 410 || y > 450) return;
  if (x >= 130 && x <= 290) {
    startBlankCharacter();
  } else if (x >= 470 && x <= 630) {
    createCharacter();
    characterIsDirty = false;
    characterHasSavedCopy = false;
    enterEditor();
  } else if (x >= 810 && x <= 970) {
    jsonFileInput.elt.value = "";
    jsonFileInput.elt.click();
  }
}

function startBlankCharacter() {
  resetHistory();
  resetAnimationData();
  joints = [];
  bones = [];
  effects = [];
  nextJointId = 0;
  nextBoneId = 0;
  nextEffectId = 0;
  selectedJoint = null;
  selectedBone = null;
  selectedEffect = null;
  connectMode = false;
  connectStart = null;
  addJointAt("Joint 0", 380, 300);
  selectedJoint = joints[0].id;
  extensionCheckbox.checked(false);
  characterIsDirty = false;
  characterHasSavedCopy = false;
  refreshJointSelect();
  refreshBoneSelect();
  if (typeof refreshEffectSelect === "function") refreshEffectSelect();
  rebuildBeamTypeOptions();
  syncProperties();
  enterEditor();
}

function enterEditor() {
  currentScreen = "editor";
  setEditorControlsVisible(workspaceMode === "edit");
  syncProperties();
  positionControls();
}

function returnToStartScreen() {
  if (
    characterIsDirty &&
    !window.confirm(
      "Return to the start screen? Unsaved changes will be lost unless you Quick Save or export JSON first."
    )
  ) {
    return;
  }
  currentScreen = "start";
  connectMode = false;
  connectStart = null;
  dragging = false;
  setEditorControlsVisible(false);
  update3DViewportLayout();
}

function setEditorControlsVisible(visible) {
  if (typeof setPropertiesControlsVisible === "function") setPropertiesControlsVisible(visible);
  const controls = [
    jointSelect,
    boneSelect,
    nameInput,
    xInput,
    yInput,
    zInput,
    beamTypeSelect,
    colorSelect,
    effectSelect,
    effectTypeSelect,
    effectJointSelect,
    effectColorSelect,
    effectSizeInput,
  ];
  for (const control of controls) {
    if (!control) continue;
    if (visible) control.show();
    else control.hide();
  }
}

function handlePropertiesPanelClick(x, y) {
  if (y < 122 || y > 151) return;
  const index = Math.floor((x - (panelX + 20)) / 68);
  const tabs = ["joint", "bone", "effect"];
  if (index >= 0 && index < tabs.length) setPropertiesTab(tabs[index]);
}

function handleAnimationPanelClick(x, y) {
  // Scroll arrows are part of the topmost dropdown layer.
  const ddX = panelX + 20;
  if (animationPanelDropdown) {
    const dropdownMeta = {
      clips: [236, 29, animationClips.length, 6],
      triggerType: [302, 26, 4, 4],
      triggerCondition: [358, 24, 14, 4],
      triggerButton: [414, 24, 9, 3],
      triggerAbility: [414, 24, 3, 3],
    }[animationPanelDropdown];
    let [top, rowH, count, visibleRows] = dropdownMeta;
    let visible = Math.min(count, visibleRows);
    let bottom = top + visible * rowH;
    if (
      count > visible &&
      x >= ddX + 218 &&
      x <= ddX + 270 &&
      y >= bottom + 14 &&
      y <= bottom + 34
    ) {
      animationPanelDropdownScroll = constrain(
        animationPanelDropdownScroll + (x >= ddX + 244 ? 1 : -1),
        0,
        count - visible
      );
      return;
    }
  }
  if (y >= 122 && y <= 151) {
    const i = Math.floor((x - (panelX + 20)) / 68);
    const tabs = ["clips", "frames", "settings", "triggers"];
    if (i >= 0 && i < 4) {
      animationPanelTab = tabs[i];
      return;
    }
  }
  const inButton = (y1, y2, x1, x2) =>
    y >= y1 && y <= y2 && x >= panelX + x1 && x <= panelX + x2;
  if (animationPanelTab === "clips") {
    if (inButton(202, 234, 20, 290)) {
      animationPanelDropdown =
        animationPanelDropdown === "clips" ? null : "clips";
      animationPanelDropdownScroll = 0;
      return;
    }
    if (
      animationPanelDropdown === "clips" &&
      x >= ddX &&
      x <= ddX + 270 &&
      y >= 236 &&
      y < 236 + Math.min(animationClips.length, 6) * 29
    ) {
      const index = animationPanelDropdownScroll + Math.floor((y - 236) / 29);
      if (animationClips[index]) {
        if (animationIsPlaying) stopAnimationPlayback(true);
        syncActiveAnimation();
        activeAnimationId = animationClips[index].id;
        animationKeyframes = animationClips[index].keyframes;
        selectedKeyframeId = animationKeyframes.length
          ? animationKeyframes[0].id
          : null;
        timelineStartIndex = 0;
        copiedKeyframeData = null;
      }
      animationPanelDropdown = null;
      return;
    }
    if (animationPanelDropdown !== "clips") {
      if (inButton(414, 444, 20, 102)) {
        createAnimationClip();
        return;
      }
      if (inButton(414, 444, 110, 198)) {
        renameActiveAnimation();
        return;
      }
      if (inButton(414, 444, 206, 290)) {
        deleteActiveAnimation();
        return;
      }
    }
  }
  if (animationPanelTab === "frames") {
    const selectedFrame = getSelectedKeyframe();
    const selectedIndex = selectedFrame
      ? animationKeyframes.findIndex((f) => f.id === selectedFrame.id)
      : -1;
    const canTween =
      !animationIsPlaying &&
      selectedIndex >= 0 &&
      selectedIndex < animationKeyframes.length - 1;

    if (inButton(200, 232, 20, 290)) {
      recordAnimationKeyframe();
      return;
    }

    const stripX = panelX + 20,
      stripY = 244,
      cellW = 46,
      cellGap = 7;
    if (y >= stripY && y <= stripY + 40) {
      for (let slot = 0; slot < 5; slot++) {
        const index = timelineStartIndex + slot;
        if (index >= animationKeyframes.length) break;
        const cellX = stripX + slot * (cellW + cellGap);
        if (x >= cellX && x <= cellX + cellW) {
          selectedKeyframeId = animationKeyframes[index].id;
          return;
        }
      }
    }

    if (inButton(324, 350, 20, 96)) {
      timelineStartIndex = Math.max(0, timelineStartIndex - 5);
      return;
    }
    if (inButton(324, 350, 214, 290)) {
      timelineStartIndex = Math.min(
        Math.max(0, animationKeyframes.length - 5),
        timelineStartIndex + 5
      );
      return;
    }

    if (canTween && tweenFrameCount > 1 && inButton(358, 386, 20, 54)) {
      tweenFrameCount--;
      return;
    }
    if (canTween && tweenFrameCount < 20 && inButton(358, 386, 142, 176)) {
      tweenFrameCount++;
      return;
    }
    if (canTween && inButton(358, 386, 184, 290)) {
      if (typeof insertTweenFrames === "function") {
        insertTweenFrames(tweenFrameCount);
      }
      return;
    }

    if (inButton(394, 422, 20, 104)) {
      copySelectedKeyframe();
      return;
    }
    if (inButton(394, 422, 112, 196)) {
      pasteCopiedKeyframe();
      return;
    }
    if (inButton(394, 422, 204, 290)) {
      duplicateSelectedKeyframe();
      return;
    }
    if (inButton(430, 458, 20, 146)) {
      applySelectedKeyframe();
      return;
    }
    if (inButton(430, 458, 160, 290)) {
      deleteSelectedKeyframe();
      return;
    }
  }
  if (animationPanelTab === "settings") {
    if (inButton(226, 256, 20, 290)) {
      cycleAnimationPlaybackMode();
      return;
    }
    if (inButton(298, 326, 20, 146)) {
      adjustActiveAnimationDuration(-1, 16);
      return;
    }
    if (inButton(298, 326, 160, 290)) {
      adjustActiveAnimationDuration(1, 16);
      return;
    }
    if (inButton(332, 360, 20, 146)) {
      adjustActiveAnimationDuration(-1, 1);
      return;
    }
    if (inButton(332, 360, 160, 290)) {
      adjustActiveAnimationDuration(1, 1);
      return;
    }
  }
  if (animationPanelTab === "triggers") {
    const clip = getActiveAnimation();
    if (!clip || animationIsPlaying) return;

    if (inButton(218, 244, 20, 146)) {
      configureActiveAnimationPriority();
      return;
    }
    if (inButton(218, 244, 160, 290)) {
      toggleActiveAnimationInterruptible();
      return;
    }

    if (inButton(274, 302, 20, 290)) {
      animationPanelDropdown =
        animationPanelDropdown === "triggerType" ? null : "triggerType";
      animationPanelDropdownScroll = 0;
      return;
    }
    if (
      animationPanelDropdown === "triggerType" &&
      x >= ddX &&
      x <= ddX + 270 &&
      y >= 302 &&
      y < 302 + 4 * 26
    ) {
      const types = ["none", "default", "builtin", "custom"];
      const type =
        types[animationPanelDropdownScroll + Math.floor((y - 302) / 26)];
      if (type) {
        if (type === "custom") {
          const expression = window.prompt(
            "Workshop condition expression:",
            "Is Reloading(Event Player) == True"
          );
          if (expression !== null && expression.trim()) {
            beginHistoryAction();
            clip.trigger = { type: "custom", expression: expression.trim() };
            commitHistoryAction();
          }
        } else {
          beginHistoryAction();
          if (type === "default")
            animationClips.forEach(
              (c) =>
                (c.trigger = { type: c.id === clip.id ? "default" : "none" })
            );
          else clip.trigger = { type };
          commitHistoryAction();
        }
      }
      animationPanelDropdown = null;
      return;
    }
    const currentTrigger = normalizeAnimationTrigger(
      clip.trigger,
      animationClips.indexOf(clip)
    );
    if (currentTrigger.type === "builtin") {
      if (inButton(330, 358, 20, 290)) {
        animationPanelDropdown =
          animationPanelDropdown === "triggerCondition"
            ? null
            : "triggerCondition";
        animationPanelDropdownScroll = 0;
        return;
      }
      if (
        ["buttonHeld"].includes(currentTrigger.condition) &&
        inButton(386, 414, 20, 290)
      ) {
        animationPanelDropdown =
          animationPanelDropdown === "triggerButton" ? null : "triggerButton";
        animationPanelDropdownScroll = 0;
        return;
      }
      if (
        currentTrigger.condition === "usingAbility" &&
        inButton(386, 414, 20, 290)
      ) {
        animationPanelDropdown =
          animationPanelDropdown === "triggerAbility" ? null : "triggerAbility";
        animationPanelDropdownScroll = 0;
        return;
      }
      if (
        animationPanelDropdown === "triggerCondition" &&
        x >= ddX &&
        x <= ddX + 270 &&
        y >= 358 &&
        y < 358 + 4 * 24
      ) {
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
        const condition =
          conditions[animationPanelDropdownScroll + Math.floor((y - 358) / 24)];
        if (condition) {
          beginHistoryAction();
          clip.trigger = { ...currentTrigger, type: "builtin", condition };
          commitHistoryAction();
        }
        animationPanelDropdown = null;
        return;
      }
      if (
        ["triggerButton", "triggerAbility"].includes(animationPanelDropdown)
      ) {
        const isButton = animationPanelDropdown === "triggerButton";
        const options = isButton
          ? [
              "primaryFire",
              "secondaryFire",
              "jump",
              "crouch",
              "interact",
              "reload",
              "ability1",
              "ability2",
              "ultimate",
            ]
          : ["ability1", "ability2", "ultimate"];
        const top = 414;
        const visible = 3;
        if (x >= ddX && x <= ddX + 270 && y >= top && y < top + visible * 24) {
          const value =
            options[animationPanelDropdownScroll + Math.floor((y - top) / 24)];
          if (value) {
            beginHistoryAction();
            clip.trigger = {
              ...currentTrigger,
              [isButton ? "button" : "ability"]: value,
            };
            commitHistoryAction();
          }
          animationPanelDropdown = null;
          return;
        }
      }
    }
    if (currentTrigger.type === "custom" && inButton(320, 358, 20, 290)) {
      configureActiveAnimationTrigger();
      return;
    }
  }
  if (inButton(510, 544, 20, 150)) {
    playAnimation();
    return;
  }
  if (inButton(510, 544, 160, 290)) {
    stopAnimationPlayback(true);
    statusMessage = "Playback stopped.";
    statusMessageUntil = frameCount + 120;
    return;
  }
}

// Mouse-wheel scrolling for open animation dropdowns.
function mouseWheel(event) {
  if (currentScreen === "start") return;

  // Preserve the animation editor's existing dropdown scrolling behaviour.
  if (animationPanelDropdown && workspaceMode === "animation") {
    const meta = {
    clips: [236, 29, animationClips.length, 6],
    triggerType: [302, 26, 4, 4],
    triggerCondition: [358, 24, 14, 4],
    triggerButton: [414, 24, 10, 3],
    triggerAbility: [472, 25, 3, 3],
  }[animationPanelDropdown];
  const [top, rowH, count, maxVisible] = meta;
  const visible = Math.min(count, maxVisible);
  const maxScroll = Math.max(0, count - visible);

  // Keep wheel input captured while a dropdown is open. This avoids the page
  // consuming the event before p5 can update the dropdown's scroll position.
    if (mouseX >= panelX + 20 && mouseX <= panelX + 290) {
      if (maxScroll > 0) {
        const direction = event.deltaY > 0 ? 1 : -1;
        animationPanelDropdownScroll = constrain(
          animationPanelDropdownScroll + direction,
          0,
          maxScroll
        );
      }
      return false;
    }
  }

  // Zoom only when the pointer is over the 2D drawing area, not the toolbar
  // or properties/animation panels. Keep the world point under the cursor fixed.
  if (
    viewportMode !== "2D" ||
    mouseX < 0 || mouseX >= viewW ||
    mouseY < 62 || mouseY >= height - 35
  ) return;

  const oldZoom = zoom2D;
  const zoomFactor = Math.exp(-event.deltaY * 0.001);
  const newZoom = constrain(oldZoom * zoomFactor, MIN_ZOOM_2D, MAX_ZOOM_2D);
  if (newZoom === oldZoom) return false;

  const worldX = (mouseX - pan2DX) / oldZoom;
  const worldY = (mouseY - pan2DY) / oldZoom;
  zoom2D = newZoom;
  pan2DX = mouseX - worldX * zoom2D;
  pan2DY = mouseY - worldY * zoom2D;
  return false;
}
