const Toolbar = (() => {
  let openMenu = null;
  let actionHandler = null;

  const MENUS = {
    File: [
      { label: "Save JSON", action: "Save JSON", shortcut: "Ctrl+S" },
      { label: "Quick Save", action: "Quick Save", shortcut: "Ctrl+Shift+S" }
    ],
    Edit: [
      { label: "Undo", action: "Undo", shortcut: "Ctrl+Z", disabled: () => typeof undoHistory !== "undefined" && undoHistory.length === 0 },
      { label: "Redo", action: "Redo", shortcut: "Ctrl+Y", disabled: () => typeof redoHistory !== "undefined" && redoHistory.length === 0 },
      { sep: true },
      { label: "Add Joint", action: "Add Joint", shortcut: "A" },
      { label: "Connect Bones", action: "Connect Bones", shortcut: "C" },
      { label: "Add Effect", action: "Add Effect", shortcut: "E" },
      { label: "Delete Selected", action: "Delete Selected", shortcut: "Del" },
      { sep: true },
      { label: "Reset Character", action: "Reset Character" }
    ],
    View: [
      { label: "Switch 2D / 3D", action: "Switch 2D / 3D", shortcut: "Tab" }
    ]
  };

  function syncLayout() {
  const bar = document.getElementById("app-toolbar");
  if (!bar) return;

  if (typeof canvas !== "undefined" && canvas && canvas.elt) {
    const rect = canvas.elt.getBoundingClientRect();
    bar.style.left = rect.left + "px";
    bar.style.width = rect.width + "px";
  } else if (typeof canvasW !== "undefined") {
    bar.style.left = "0px";
    bar.style.width = canvasW + "px";
  }
}

  function init(onAction) {
    actionHandler = onAction;
    render();

    syncLayout();
    window.addEventListener("resize", syncLayout);

    document.addEventListener("click", (e) => {
      if (!e.target.closest("#app-toolbar")) closeAll();
    });
  }

  function closeAll() {
    openMenu = null;
    document.querySelectorAll(".tb-dropdown").forEach((el) => el.classList.remove("open"));
    document.querySelectorAll(".tb-btn[data-menu]").forEach((el) => el.classList.remove("is-open"));
  }

  function trigger(action) {
    closeAll();
    if (typeof actionHandler === "function") {
      actionHandler(action);
    }
    syncLayout();
    syncState();
  }

  function render() {
    const root = document.getElementById("app-toolbar");
    if (!root) return;

    root.innerHTML = "";

    const left = document.createElement("div");
    left.className = "tb-group";

    // File / Edit / View menus
    Object.entries(MENUS).forEach(([name, items]) => {
      const wrap = document.createElement("div");
      wrap.className = "tb-menu-wrap";

      const btn = document.createElement("button");
      btn.className = "tb-btn";
      btn.dataset.menu = name;
      btn.textContent = name;

      const drop = document.createElement("div");
      drop.className = "tb-dropdown";
      drop.dataset.dropdown = name;

      items.forEach((item) => {
        if (item.sep) {
          const sep = document.createElement("div");
          sep.className = "tb-sep";
          drop.appendChild(sep);
          return;
        }
        const row = document.createElement("button");
        row.className = "tb-item";
        row.dataset.action = item.action;
        row.innerHTML = `<span>${item.label}</span>${item.shortcut ? `<span class="tb-shortcut">${item.shortcut}</span>` : ""}`;
        row.addEventListener("click", () => trigger(item.action));
        drop.appendChild(row);
      });

      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const wasOpen = openMenu === name;
        closeAll();
        if (!wasOpen) {
          openMenu = name;
          btn.classList.add("is-open");
          drop.classList.add("open");
          syncState();
        }
      });

      wrap.append(btn, drop);
      left.appendChild(wrap);
    });

    // Divider + Segmented Workspace Switcher
    const div = document.createElement("div");
    div.className = "tb-divider";
    left.appendChild(div);

    const seg = document.createElement("div");
    seg.className = "tb-segment";
    seg.innerHTML = `
      <button data-ws="character" class="active">Character</button>
      <button data-ws="animation">Animation</button>
    `;
    seg.querySelectorAll("button").forEach((b) => {
      b.addEventListener("click", () => {
        trigger(b.dataset.ws === "animation" ? "Animation Editor" : "Character Editor");
      });
    });
    left.appendChild(seg);

    // Right side: Export + Exit
    const right = document.createElement("div");
    right.className = "tb-group";

    const extBtn = document.createElement("button");
    extBtn.className = "tb-btn";
    extBtn.id = "tb-extensions-btn";
    extBtn.type = "button";
    extBtn.textContent = "Extensions";
    extBtn.title = "Toggle Overwatch Workshop Extensions";
    extBtn.addEventListener("click", () => {
      if (typeof extensionCheckbox === "undefined" || !extensionCheckbox) return;
      const nextState = !extensionCheckbox.checked();
      const b = typeof getSelectedBone === "function" ? getSelectedBone() : null;

      if (typeof beginHistoryAction === "function") {
        beginHistoryAction({ extensionsEnabled: !nextState });
      }
      extensionCheckbox.checked(nextState);
      if (!nextState && b && typeof extensionBeamTypes !== "undefined" && extensionBeamTypes.includes(b.beamType)) {
        b.beamType = "Good Beam";
      }
      if (typeof rebuildBeamTypeOptions === "function") rebuildBeamTypeOptions();
      if (typeof syncProperties === "function") syncProperties();
      if (typeof commitHistoryAction === "function") commitHistoryAction();
      syncState();
    });

    const exportBtn = document.createElement("button");
    exportBtn.className = "tb-btn-primary";
    exportBtn.textContent = "Export Workshop";
    exportBtn.addEventListener("click", () => trigger("Full Workshop Export"));

    const exitBtn = document.createElement("button");
    exitBtn.className = "tb-btn";
    exitBtn.textContent = "Exit";
    exitBtn.addEventListener("click", () => trigger("Exit"));

    const themeBtn = document.createElement("button");
    themeBtn.className = "tb-btn";
    themeBtn.id = "tb-theme-btn";
    themeBtn.type = "button";
    themeBtn.addEventListener("click", () => {
      if (typeof toggleEditorTheme === "function") toggleEditorTheme();
    });

    right.append(themeBtn, extBtn, exportBtn, exitBtn);
    root.append(left, right);
  }

  function syncState() {
    // Update Undo/Redo disabled states
    Object.values(MENUS).flat().forEach((item) => {
      if (item.disabled) {
        const el = document.querySelector(`.tb-item[data-action="${item.action}"]`);
        if (el) el.disabled = Boolean(item.disabled());
      }
    });

    const extBtn = document.getElementById("tb-extensions-btn");
    if (extBtn && typeof extensionCheckbox !== "undefined" && extensionCheckbox) {
      extBtn.classList.toggle("is-active", Boolean(extensionCheckbox.checked()));
    }

    const themeBtn = document.getElementById("tb-theme-btn");
    if (themeBtn && typeof themeMode !== "undefined") {
      themeBtn.textContent = themeMode === "dark" ? "☀ Light" : "☾ Dark";
      themeBtn.title = "Switch editor appearance";
      themeBtn.setAttribute("aria-label", themeBtn.title);
    }

    // Sync active workspace tab
    if (typeof workspaceMode !== "undefined") {
      document.querySelectorAll(".tb-segment button").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.ws === workspaceMode);
      });
    }
  }

  return { init, syncState, closeAll };
})();