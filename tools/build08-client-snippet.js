
// === BUILD 0.8 DIRECT QR + ROUTE UI BEGIN ===
const SPY_BUILD_08 = "0.8";
const SPY_PROD_URL_08 = "https://spy-party-b48ad.web.app";

function missionLabel08_(missionId) {
  const labels = {
    M01: "Family Reunion",
    M02: "Full Cell",
    M03: "Dead Drop",
    M04: "Eyes Only",
    M05: "Safe Route",
    M06: "Number Station",
    M07: "Foreign Contact",
    M08: "The Courier",
    M09: "Loose Lips",
    M10: "Rendez-vous Radio",
    M11: "Flash Transmission",
    M12: "Operation Checkmate",
    M13: "Course Express",
    M14: "Triangulation",
    M15: "Infiltration"
  };
  return labels[missionId] || missionId;
}

function ensureBuild08Styles_() {
  if (document.getElementById("spyBuild08Styles")) return;
  const style = document.createElement("style");
  style.id = "spyBuild08Styles";
  style.textContent = `
    #spyRoute08Fab{position:fixed;right:16px;bottom:16px;z-index:10020;border:1px solid rgba(255,255,255,.22);background:#111827;color:#fff;border-radius:999px;padding:10px 14px;font:700 12px/1.2 system-ui;letter-spacing:.04em;box-shadow:0 12px 32px rgba(0,0,0,.34);cursor:pointer}
    #spyRoute08Panel{position:fixed;right:16px;bottom:66px;z-index:10019;width:min(390px,calc(100vw - 32px));max-height:70vh;overflow:auto;background:#0f172a;color:#f8fafc;border:1px solid rgba(255,255,255,.16);border-radius:18px;padding:18px;box-shadow:0 20px 55px rgba(0,0,0,.45);font-family:system-ui}
    #spyRoute08Panel[hidden]{display:none!important}
    #spyRoute08Panel .r08-eyebrow{font-size:11px;text-transform:uppercase;letter-spacing:.12em;opacity:.7}
    #spyRoute08Panel h3{margin:6px 0 8px;font-size:20px}
    #spyRoute08Panel p{margin:6px 0;color:#cbd5e1;font-size:13px;line-height:1.45}
    #spyRoute08Panel ol{margin:14px 0 0;padding-left:22px}
    #spyRoute08Panel li{margin:8px 0;line-height:1.35}
    #spyRoute08Notice{position:fixed;inset:16px 16px auto;z-index:10030;background:#7f1d1d;color:#fff;border-radius:14px;padding:14px 16px;box-shadow:0 16px 40px rgba(0,0,0,.35);font:600 14px/1.4 system-ui}
  `;
  document.head.appendChild(style);
}

function showDirectQrNotice08_(message) {
  ensureBuild08Styles_();
  let notice = document.getElementById("spyRoute08Notice");
  if (!notice) {
    notice = document.createElement("div");
    notice.id = "spyRoute08Notice";
    document.body.appendChild(notice);
  }
  notice.textContent = message;
}

function mountRouteUi08_(routeData) {
  if (!routeData || !Array.isArray(routeData.route) || routeData.route.length === 0) return;
  ensureBuild08Styles_();

  let fab = document.getElementById("spyRoute08Fab");
  let panel = document.getElementById("spyRoute08Panel");

  if (!fab) {
    fab = document.createElement("button");
    fab.id = "spyRoute08Fab";
    fab.type = "button";
    fab.textContent = "MON PARCOURS";
    document.body.appendChild(fab);
  }

  if (!panel) {
    panel = document.createElement("aside");
    panel.id = "spyRoute08Panel";
    panel.hidden = true;
    document.body.appendChild(panel);
  }

  panel.innerHTML = `
    <div class="r08-eyebrow">Spy Party // parcours ${SPY_BUILD_08}</div>
    <h3>${String(routeData.agentCode || "Agent")}</h3>
    <p>${Number(routeData.randomMissionCount || 0)} mission(s) personnelle(s) aléatoire(s), entre l'ouverture et le final.</p>
    <ol>${routeData.route.map(id => `<li><strong>${id}</strong> — ${missionLabel08_(id)}</li>`).join("")}</ol>
  `;

  fab.onclick = () => {
    panel.hidden = !panel.hidden;
  };
}

async function fetchMissionRoute08_() {
  let token = "";
  try {
    token = localStorage.getItem("SPY_AGENT_TOKEN") || "";
  } catch (_) {}
  if (!token) return null;

  try {
    const result = await call("getMyMissionRoute08")({ token });
    const data = result && result.data ? result.data : null;
    if (data && data.ok) {
      mountRouteUi08_(data);
      window.__SPY_ROUTE_08 = data;
      return data;
    }
  } catch (error) {
    console.warn("[BUILD 0.8] Parcours indisponible", error);
  }
  return null;
}

async function handleDirectLocation08_() {
  const url = new URL(window.location.href);
  const locationId = String(url.searchParams.get("loc") || "").trim();
  if (!locationId) return;

  ensureBuild08Styles_();

  let token = "";
  try {
    token = localStorage.getItem("SPY_AGENT_TOKEN") || "";
  } catch (_) {}

  if (!token) {
    showDirectQrNotice08_(
      "QR de terrain détecté. Ouvre d'abord une fois ton terminal avec le QR de ta carte agent sur ce téléphone, puis rescane ce QR."
    );
    return;
  }

  const onceKey = `SPY_BUILD08_LOC_${locationId}`;
  try {
    if (sessionStorage.getItem(onceKey) === "pending") return;
    sessionStorage.setItem(onceKey, "pending");
  } catch (_) {}

  try {
    showDirectQrNotice08_("Point de terrain détecté — validation en cours…");
    await call("scanLocation")({
      token,
      locationId,
      locationToken: locationId,
      location: locationId
    });

    try { sessionStorage.setItem(onceKey, "done"); } catch (_) {}
    url.searchParams.delete("loc");
    url.searchParams.set("field", "validated");
    window.location.replace(url.toString());
  } catch (error) {
    try { sessionStorage.removeItem(onceKey); } catch (_) {}
    showDirectQrNotice08_(
      `Validation impossible : ${error && error.message ? error.message : "erreur inconnue"}`
    );
  }
}

window.addEventListener("load", () => {
  setTimeout(() => {
    handleDirectLocation08_();
    fetchMissionRoute08_();
  }, 350);
});
// === BUILD 0.8 DIRECT QR + ROUTE UI END ===
