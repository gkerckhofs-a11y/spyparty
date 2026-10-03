/* Local-only printing. Uses saved URLs, never prepare(), random generation,
 * Firebase, storage or a remote QR service. Graphics themselves are sensitive. */
(function (root) {
  "use strict";
  const BORDER = 4;
  const fail = () => { throw new Error("Impossible de vérifier ces QR. Reprenez la sauvegarde privée d'origine. Aucun contenu n'a été envoyé."); };
  function freeze(value) {
    if (value && typeof value === "object") { Object.values(value).forEach(freeze); Object.freeze(value); }
    return value;
  }
  function encode(url) {
    if (typeof root.qrcode !== "function" || typeof root.jsQR !== "function") fail();
    const qr = root.qrcode(0, "Q"); qr.addData(url, "Byte"); qr.make();
    const size = qr.getModuleCount(), width = size + BORDER * 2;
    if (!Number.isSafeInteger(size) || size < 21 || size > 177) fail();
    const matrix = Array.from({ length: width }, (_, y) => Array.from({ length: width }, (_, x) =>
      x >= BORDER && y >= BORDER && x < size + BORDER && y < size + BORDER && qr.isDark(y - BORDER, x - BORDER)));
    // Decode the actual matrix independently before making anything printable.
    const scale = 4, side = width * scale, pixels = new Uint8ClampedArray(side * side * 4);
    for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
      const i = (y * side + x) * 4, value = matrix[Math.floor(y / scale)][Math.floor(x / scale)] ? 0 : 255;
      pixels[i] = pixels[i + 1] = pixels[i + 2] = value; pixels[i + 3] = 255;
    }
    const decoded = root.jsQR(pixels, side, side, { inversionAttempts: "dontInvert" });
    if (!decoded || decoded.data !== url) fail();
    return matrix;
  }
  async function readModel(file) {
    try {
      const checked = await root.SpyQrPack.readBackup(file);
      const entries = [];
      for (const entry of checked.pack.entries) entries.push({ locationId: entry.locationId, name: entry.name, matrix: encode(entry.url) });
      // No raw keys/URLs in the returned model or any attributes, labels or logs.
      return freeze({ projectId: checked.manifest.projectId, setId: checked.manifest.setId,
        fingerprint: checked.manifestSha256, entries });
    } catch (_) { fail(); }
  }
  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  }
  function svgFor(entry) {
    const matrix = entry.matrix, width = matrix.length;
    if (width < 29 || width > 185 || !matrix.every(row => row.length === width && row.every(cell => typeof cell === "boolean"))) fail();
    const ns = "http://www.w3.org/2000/svg", svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", `0 0 ${width} ${width}`); svg.setAttribute("class", "qr-symbol");
    svg.setAttribute("role", "img"); svg.setAttribute("aria-label", `QR du lieu ${entry.locationId}`);
    svg.setAttribute("shape-rendering", "crispEdges");
    const bg = document.createElementNS(ns, "rect"); bg.setAttribute("width", String(width)); bg.setAttribute("height", String(width)); bg.setAttribute("fill", "#fff");
    const ink = document.createElementNS(ns, "path"), path = [];
    for (let y = 0; y < width; y++) for (let x = 0; x < width; x++) if (matrix[y][x]) path.push(`M${x} ${y}h1v1h-1z`);
    ink.setAttribute("d", path.join("")); ink.setAttribute("fill", "#000"); svg.append(bg, ink); return svg;
  }
  function renderSheets(host, model, ids, format) {
    if (!model || !["a6", "a4"].includes(format) || !Array.isArray(ids) || !ids.length ||
        new Set(ids).size !== ids.length || ids.some(id => !model.entries.some(e => e.locationId === id))) fail();
    const entries = model.entries.filter(e => ids.includes(e.locationId));
    const pages = [], perPage = format === "a4" ? 4 : 1;
    for (let i = 0; i < entries.length; i += perPage) {
      const page = element("section", undefined, "print-sheet " + format);
      for (const entry of entries.slice(i, i + perPage)) {
        const card = element("article", undefined, "qr-card"); card.dataset.location = entry.locationId;
        card.append(element("div", "SPY PARTY // 1964", "wordmark"), element("div", "POINT DE TERRAIN · " + entry.locationId, "eyebrow"),
          element("h2", entry.name, "location-name" + (entry.name.length > 110 ? " very-long" : entry.name.length > 60 ? " long" : entry.name.length > 30 ? " medium" : "")), svgFor(entry),
          element("p", "Scannez depuis votre mission.\nPoursuivez discrètement votre opération.", "scan-instruction"),
          element("p", `Jeu ${model.setId} · ${model.projectId}`, "print-reference"));
        page.appendChild(card);
      }
      pages.push(page);
    }
    host.replaceChildren(...pages);
    return { cards: entries.length, pages: pages.length };
  }
  function mount() {
    const input = document.getElementById("printBackup"), host = document.getElementById("printSheets");
    if (!input || !host || input.dataset.printMounted === "1") return null;
    input.dataset.printMounted = "1";
    const format = document.getElementById("printFormat"), selection = document.getElementById("printSelection");
    const go = document.getElementById("printGo"), clear = document.getElementById("printClear");
    const status = document.getElementById("printStatus"), summary = document.getElementById("printSummary");
    const confirm = document.getElementById("printConfirm"), pageStyle = document.getElementById("printPageStyle");
    let model = null, busy = false, revision = 0, selected = [], disposed = false, printable = false;
    function controls() {
      go.disabled = busy || !model || !selected.length || !confirm.checked || disposed || !printable || !pageStyle.sheet;
      format.disabled = busy || !model || disposed; clear.disabled = disposed;
    }
    function reset() {
      model = null; selected = []; printable = false; confirm.checked = false; host.replaceChildren(); selection.replaceChildren(); summary.textContent = "";
      document.body.classList.remove("print-ready"); controls();
    }
    function preview() {
      printable = false; document.body.classList.remove("print-ready");
      if (!model || !selected.length) { host.replaceChildren(); summary.textContent = "Sélectionnez au moins un lieu."; controls(); return; }
      try {
        pageStyle.href = format.value === "a4" ? "/qr-print-a4.css" : "/qr-print-a6.css";
        const count = renderSheets(host, model, selected, format.value);
        summary.textContent = `${count.cards} QR · ${count.pages} page(s) · projet ${model.projectId} · jeu ${model.setId}. Installation Firebase non vérifiée.`;
        printable = true;
      } catch (_) { host.replaceChildren(); status.textContent = "Rendu impossible. Aucune fiche imprimable n'a été conservée."; }
      controls();
    }
    input.onchange = async () => {
      if (disposed) return;
      const file = input.files?.[0]; if (!file) return;
      const request = ++revision; busy = true; reset(); status.textContent = "Lecture locale et vérification des dix QR…";
      try {
        const next = await readModel(file);
        if (disposed || request !== revision) return;
        model = next; selected = next.entries.map(e => e.locationId);
        for (const entry of next.entries) {
          const label = element("label", undefined, "location-choice"), checkbox = element("input");
          checkbox.type = "checkbox"; checkbox.checked = true; checkbox.value = entry.locationId;
          checkbox.onchange = () => {
            if (disposed || model !== next) return;
            selected = checkbox.checked ? [...new Set([...selected, entry.locationId])] : selected.filter(id => id !== entry.locationId);
            confirm.checked = false; preview();
          };
          label.append(checkbox, element("span", `${entry.locationId} — ${entry.name}`)); selection.appendChild(label);
        }
        status.textContent = "Dix QR décodés et comparés aux URL sauvegardées. Aucune clé recréée, aucun envoi ni installation effectués.";
        preview();
      } catch (_) {
        if (!disposed && request === revision) { reset(); status.textContent = "Sauvegarde ou QR invalide. Reprenez le fichier privé d'origine. Rien n'a été envoyé ni imprimé."; }
      } finally { if (request === revision) { input.value = ""; busy = false; controls(); } }
    };
    format.onchange = () => { if (!busy && !disposed) { confirm.checked = false; preview(); } };
    confirm.onchange = controls;
    pageStyle.onload = controls;
    clear.onclick = () => { revision++; busy = false; reset(); input.value = ""; status.textContent = "Fichier et aperçu fermés localement. Aucune clé révoquée."; };
    function beforePrint() {
      const ready = !go.disabled && !busy && printable && !!pageStyle.sheet;
      document.body.classList.toggle("print-ready", ready);
    }
    function afterPrint() { document.body.classList.remove("print-ready"); }
    go.onclick = () => {
      if (go.disabled || !pageStyle.sheet) return;
      beforePrint();
      try { root.print(); status.textContent = "Dialogue d'impression ouvert. Vérifiez le format, l'échelle 100 %, les marges et l'absence d'en-têtes. L'impression ou l'enregistrement PDF n'est pas confirmé par cette page."; }
      catch (_) { afterPrint(); status.textContent = "Impression indisponible dans ce navigateur. La sauvegarde privée reste inchangée."; }
      // afterprint clears the class; do not clear early on non-blocking browsers.
    };
    root.addEventListener("beforeprint", beforePrint); root.addEventListener("afterprint", afterPrint);
    const dispose = () => { disposed = true; revision++; busy = false; reset(); input.value = "";
      root.removeEventListener("beforeprint", beforePrint); root.removeEventListener("afterprint", afterPrint); };
    root.addEventListener("pagehide", dispose, { once: true });
    controls(); return Object.freeze({ dispose });
  }
  root.SpyQrPrint = Object.freeze({ readModel, encode, svgFor, renderSheets, mount, BORDER });
  if (typeof document !== "undefined") mount();
})(globalThis);
