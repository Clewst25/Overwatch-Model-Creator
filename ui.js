let workshopExportPanel;
let workshopExportModeSelect;
let workshopExportClipSelect;
let workshopExportTextarea;
let workshopExportCopyButton;
let workshopExportCloseButton;

function refreshWorkshopExportClipOptions() {
  if (!workshopExportClipSelect) return;
  const previous = workshopExportClipSelect.value();
  workshopExportClipSelect.elt.innerHTML = "";
  const clips = Array.isArray(animationClips) ? animationClips : [];
  if (!clips.length) {
    workshopExportClipSelect.option("No animations", "");
    return;
  }
  clips.forEach((clip, index) => {
    workshopExportClipSelect.option(`${index + 1}. ${clip.name}`, String(clip.id));
  });
  const fallbackId = String(activeAnimationId ?? clips[0].id);
  const hasPrevious = clips.some((c) => String(c.id) === previous);
  workshopExportClipSelect.value(hasPrevious ? previous : fallbackId);
}

function updateWorkshopExportOutput() {
  if (!workshopExportTextarea || !workshopExportModeSelect) return;
  const mode = workshopExportModeSelect.value();
  const showClipPicker = mode === "clip";
  if (workshopExportClipSelect) {
    if (showClipPicker) workshopExportClipSelect.show();
    else workshopExportClipSelect.hide();
  }

  if (mode === "model") {
    workshopExportTextarea.value(generateWorkshopCharacterCode());
  } else if (mode === "clip") {
    const selectedId = Number(workshopExportClipSelect ? workshopExportClipSelect.value() : activeAnimationId);
    const clip = (animationClips || []).find((c) => c.id === selectedId) || getActiveAnimation();
    workshopExportTextarea.value(generateWorkshopSingleAnimationCode(clip));
  } else {
    workshopExportTextarea.value(generateWorkshopFullExportCode());
  }
}

function styleExportButton(btn, primary = false) {
  btn.style("background", primary ? "#2465a8" : "#3b4354");
  btn.style("color", "#f3f6fb");
  btn.style("border", primary ? "1px solid #6ab0ff" : "1px solid #5c667a");
  btn.style("border-radius", "6px");
  btn.style("padding", "7px 14px");
  btn.style("font-family", "Arial, sans-serif");
  btn.style("font-size", "12px");
  btn.style("font-weight", "600");
  btn.style("cursor", "pointer");
}

function createWorkshopExportControls() {
  workshopExportPanel = createDiv("");
  workshopExportPanel.position(16, 76);
  workshopExportPanel.size(748, 530);
  workshopExportPanel.style("z-index", "1000");
  workshopExportPanel.style("background", "var(--panel-bg)");
  workshopExportPanel.style("color", "var(--text-primary)");
  workshopExportPanel.style("border", "1px solid var(--panel-border)");
  workshopExportPanel.style("border-radius", "10px");
  workshopExportPanel.style("padding", "16px 18px");
  workshopExportPanel.style("box-sizing", "border-box");
  workshopExportPanel.style("box-shadow", "0 10px 28px rgba(0, 0, 0, 0.45)");
  workshopExportPanel.style("font-family", "Arial, sans-serif");
  workshopExportPanel.style("display", "none");
  workshopExportPanel.style("flex-direction", "column");
  workshopExportPanel.style("gap", "10px");

  const headerRow = createDiv("");
  headerRow.style("display", "flex");
  headerRow.style("justify-content", "space-between");
  headerRow.style("align-items", "baseline");
  headerRow.style("gap", "12px");

  const titleEl = createElement("h3", "Workshop Export");
  titleEl.style("margin", "0");
  titleEl.style("font-size", "17px");
  titleEl.style("font-weight", "700");
  titleEl.style("color", "var(--text-primary)");
  headerRow.child(titleEl);

  const hintEl = createElement("span", "Copy into Overwatch Workshop → Paste");
  hintEl.style("font-size", "11px");
  hintEl.style("color", "var(--text-muted)");
  headerRow.child(hintEl);
  workshopExportPanel.child(headerRow);

  const controlsRow = createDiv("");
  controlsRow.style("display", "flex");
  controlsRow.style("flex-wrap", "wrap");
  controlsRow.style("align-items", "center");
  controlsRow.style("gap", "8px");

  const modeLabel = createElement("span", "Export:");
  modeLabel.style("font-size", "12px");
  modeLabel.style("font-weight", "600");
  modeLabel.style("color", "var(--text-primary)");
  controlsRow.child(modeLabel);

  workshopExportModeSelect = createSelect();
  workshopExportModeSelect.option("Full (Model + Animations)", "full");
  workshopExportModeSelect.option("Model Only", "model");
  workshopExportModeSelect.option("Specific Animation", "clip");
  workshopExportModeSelect.value("full");
  workshopExportModeSelect.style("background", "var(--control-bg)");
  workshopExportModeSelect.style("color", "var(--text-primary)");
  workshopExportModeSelect.style("border", "1px solid var(--control-border)");
  workshopExportModeSelect.style("border-radius", "6px");
  workshopExportModeSelect.style("padding", "6px 10px");
  workshopExportModeSelect.style("font-family", "Arial, sans-serif");
  workshopExportModeSelect.style("font-size", "12px");
  workshopExportModeSelect.changed(() => updateWorkshopExportOutput());
  controlsRow.child(workshopExportModeSelect);

  workshopExportClipSelect = createSelect();
  workshopExportClipSelect.style("background", "var(--control-bg)");
  workshopExportClipSelect.style("color", "var(--text-primary)");
  workshopExportClipSelect.style("border", "1px solid var(--control-border)");
  workshopExportClipSelect.style("border-radius", "6px");
  workshopExportClipSelect.style("padding", "6px 10px");
  workshopExportClipSelect.style("font-family", "Arial, sans-serif");
  workshopExportClipSelect.style("font-size", "12px");
  workshopExportClipSelect.changed(() => updateWorkshopExportOutput());
  workshopExportClipSelect.hide();
  controlsRow.child(workshopExportClipSelect);

  workshopExportPanel.child(controlsRow);

  workshopExportTextarea = createElement("textarea");
  workshopExportTextarea.elt.spellcheck = false;
  workshopExportTextarea.style("flex", "1");
  workshopExportTextarea.style("width", "100%");
  workshopExportTextarea.style("min-height", "340px");
  workshopExportTextarea.style("box-sizing", "border-box");
  workshopExportTextarea.style("background", "var(--control-bg)");
  workshopExportTextarea.style("color", "var(--text-primary)");
  workshopExportTextarea.style("border", "1px solid var(--control-border)");
  workshopExportTextarea.style("border-radius", "7px");
  workshopExportTextarea.style("padding", "10px 12px");
  workshopExportTextarea.style("font-family", "Consolas, 'Courier New', monospace");
  workshopExportTextarea.style("font-size", "12px");
  workshopExportTextarea.style("line-height", "1.45");
  workshopExportTextarea.style("resize", "none");
  workshopExportPanel.child(workshopExportTextarea);

  const footerRow = createDiv("");
  footerRow.style("display", "flex");
  footerRow.style("justify-content", "flex-end");
  footerRow.style("gap", "8px");

  workshopExportCopyButton = createButton("Select All Code");
  styleExportButton(workshopExportCopyButton, true);
  workshopExportCopyButton.mousePressed(() => {
    workshopExportTextarea.elt.focus();
    workshopExportTextarea.elt.select();
  });
  footerRow.child(workshopExportCopyButton);

  workshopExportCloseButton = createButton("Close");
  styleExportButton(workshopExportCloseButton, false);
  workshopExportCloseButton.mousePressed(() => workshopExportPanel.style("display", "none"));
  footerRow.child(workshopExportCloseButton);

  workshopExportPanel.child(footerRow);
}


// Open the Workshop export panel and populate it with generated code.
function openWorkshopExport() {
  if (!workshopExportPanel) return;
  if (typeof syncActiveAnimation === "function") syncActiveAnimation();
  refreshWorkshopExportClipOptions();
  updateWorkshopExportOutput();
  workshopExportPanel.style("display", "flex");
  workshopExportTextarea.elt.focus();
  workshopExportTextarea.elt.select();
  statusMessage = "Workshop export ready.";
  statusMessageUntil = frameCount + 150;
}
