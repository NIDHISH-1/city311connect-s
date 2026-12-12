/* City311 Connect — Interactive Real 3D MapLibre GL JS 4.7.1 City Engine */
(() => {
  "use strict";

  /* Verified NYC Open Data 311 sample extract totals (8,000 rows across 4 sampled days through Dec 4, 2026) */
  const BOROUGHS = [
    {name: "Manhattan", lat: 40.7831, lng: -73.9712, requests: 1460, unresolved: 40},
    {name: "Brooklyn", lat: 40.6782, lng: -73.9442, requests: 2485, unresolved: 101},
    {name: "Queens", lat: 40.7282, lng: -73.7949, requests: 2129, unresolved: 115},
    {name: "Bronx", lat: 40.8448, lng: -73.8648, requests: 1651, unresolved: 24},
    {name: "Staten Island", lat: 40.5795, lng: -74.1502, requests: 271, unresolved: 16}
  ];

  /* Illustrative ambient neighborhood civic-pulse beacons across all five NYC boroughs */
  const CIVIC_BEACONS = [
    {lng: -73.9857, lat: 40.7484, phase: 0.0, alert: false},  /* Midtown Manhattan */
    {lng: -74.0090, lat: 40.7074, phase: 0.45, alert: false}, /* Lower Manhattan */
    {lng: -73.9465, lat: 40.8116, phase: 0.82, alert: false}, /* Harlem */
    {lng: -73.9571, lat: 40.7081, phase: 0.22, alert: true},  /* Williamsburg */
    {lng: -73.9855, lat: 40.6929, phase: 0.64, alert: false}, /* Downtown Brooklyn */
    {lng: -73.9787, lat: 40.6681, phase: 0.14, alert: false}, /* Park Slope */
    {lng: -73.9235, lat: 40.7644, phase: 0.52, alert: false}, /* Astoria */
    {lng: -73.8303, lat: 40.7675, phase: 0.36, alert: true},  /* Flushing */
    {lng: -73.7949, lat: 40.7027, phase: 0.78, alert: true},  /* Jamaica */
    {lng: -73.9178, lat: 40.8176, phase: 0.31, alert: false}, /* South Bronx */
    {lng: -73.8902, lat: 40.8621, phase: 0.91, alert: false}, /* Fordham */
    {lng: -74.0764, lat: 40.6437, phase: 0.58, alert: false}  /* St. George */
  ];

  const STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";
  const PROVIDER_TIMEOUT_MS = 8500;
  const INTRO_FLY_DURATION_MS = 1800;
  const ORBIT_DEG_PER_SEC = 0.55;
  const ORBIT_RESUME_DELAY_MS = 8000;
  const MIN_PILLAR_HEIGHT = 680;
  const MAX_PILLAR_HEIGHT = 5600;

  const HERO_EL = document.getElementById("hero-map");
  const MAP_CONTAINER = document.getElementById("map-canvas");
  const LOADING_VEIL = document.getElementById("loading-veil");
  const PARTICLE_CANVAS = document.getElementById("ambient-particles");
  const HERO_COPY = document.querySelector(".hero-copy");

  const TOGGLE_REQUESTS = document.getElementById("toggle-requests");
  const TOGGLE_UNRESOLVED = document.getElementById("toggle-unresolved");
  const TOGGLE_SATELLITE = document.getElementById("toggle-satellite");
  const TOGGLE_VECTOR = document.getElementById("toggle-vector");
  const LEGEND_SATELLITE = document.getElementById("legend-satellite");
  const LEGEND_SATELLITE_STATE = document.getElementById("legend-satellite-state");
  const LEGEND_VECTOR = document.getElementById("legend-vector");
  const LEGEND_VECTOR_STATE = document.getElementById("legend-vector-state");
  const LEGEND_PILLARS_SWATCH = document.getElementById("legend-pillars-swatch");
  const LEGEND_PILLARS_NAME = document.getElementById("legend-pillars-name");
  const LEGEND_PILLARS_META = document.getElementById("legend-pillars-meta");
  const LEGEND_PILLARS_STATE = document.getElementById("legend-pillars-state");
  const BOROUGH_BUTTONS = Array.from(document.querySelectorAll(".borough-btn"));
  const RESET_VIEW_BTN = document.getElementById("btn-reset-view");
  const EXPLORE_BTN = document.getElementById("btn-explore");

  const CARD_EL = document.getElementById("borough-card");
  const CARD_NAME = document.getElementById("card-borough-name");
  const CARD_REQUESTS = document.getElementById("card-requests");
  const CARD_UNRESOLVED = document.getElementById("card-unresolved");
  const CARD_PCT = document.getElementById("card-pct");
  const CARD_PROGRESSBAR = document.getElementById("card-progressbar");
  const CARD_PROGRESS_FILL = document.getElementById("card-progress-fill");
  const CARD_CLOSE_BTN = document.getElementById("card-close-btn");
  const CARD_RESET_BTN = document.getElementById("card-reset-btn");

  const FALLBACK_NOTE = document.getElementById("fallback-note");
  const FALLBACK_LIST = document.getElementById("fallback-list");
  const FALLBACK_RETRY_BTN = document.getElementById("fallback-retry-btn");
  const SR_TABLE_BODY = document.getElementById("sr-borough-table-body");

  if (!HERO_EL || !MAP_CONTAINER) return;

  const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

  const state = {
    metric: "requests",
    basemap: "satellite",
    vectorFillLayers: [],
    selectedBorough: null,
    hoveredBorough: null,
    exploringCity: false,
    map: null,
    styleReady: false,
    mapRevealed: false,
    fallbackActive: false,
    introActive: false,
    introDone: false,
    orbitActive: false,
    inViewport: true,
    tabVisible: !document.hidden,
    reducedMotion: reducedMotionQuery.matches,
    currentHeights: Object.fromEntries(BOROUGHS.map(b => [b.name, 0])),
    pillarAnimRaf: 0,
    beaconRaf: 0,
    orbitRaf: 0,
    orbitLastTs: 0,
    resumeTimer: 0,
    styleGuardTimer: 0,
    revealGraceTimer: 0,
    particleRaf: 0,
    resizeObserver: null,
    mapResizeObserver: null,
    intersectionObserver: null
  };

  const numFmt = new Intl.NumberFormat("en-US");

  function unresolvedPct(b) {
    if (!b.requests) return 0;
    return (b.unresolved / b.requests) * 100;
  }

  function renderAccessibleTable() {
    if (!SR_TABLE_BODY) return;
    SR_TABLE_BODY.textContent = "";
    for (const b of BOROUGHS) {
      const tr = document.createElement("tr");
      const tdName = document.createElement("th");
      tdName.scope = "row";
      tdName.textContent = b.name;

      const tdReq = document.createElement("td");
      tdReq.textContent = numFmt.format(b.requests);

      const tdUnres = document.createElement("td");
      tdUnres.textContent = numFmt.format(b.unresolved);

      const tdPct = document.createElement("td");
      tdPct.textContent = unresolvedPct(b).toFixed(1) + "%";

      tr.append(tdName, tdReq, tdUnres, tdPct);
      SR_TABLE_BODY.appendChild(tr);
    }
  }

  function renderFallbackList() {
    if (!FALLBACK_LIST) return;
    const metric = state.metric;
    const maxVal = Math.max(...BOROUGHS.map(b => b[metric]), 1);
    FALLBACK_LIST.textContent = "";
    for (const b of BOROUGHS) {
      const li = document.createElement("li");
      li.className = "fallback-row";

      const top = document.createElement("div");
      top.className = "fallback-row-top";

      const nameSpan = document.createElement("span");
      nameSpan.className = "fallback-borough";
      nameSpan.textContent = b.name;

      const numsSpan = document.createElement("span");
      numsSpan.className = "fallback-nums";
      const pct = unresolvedPct(b).toFixed(1);
      numsSpan.textContent =
        metric === "requests"
          ? `${numFmt.format(b.requests)} requests · ${numFmt.format(b.unresolved)} open (${pct}%)`
          : `${numFmt.format(b.unresolved)} open · ${numFmt.format(b.requests)} total (${pct}%)`;

      top.append(nameSpan, numsSpan);

      const track = document.createElement("div");
      track.className = "fallback-bar-track";

      const fill = document.createElement("div");
      fill.className = metric === "unresolved" ? "fallback-bar-fill is-unresolved" : "fallback-bar-fill";
      const ratio = Math.sqrt(b[metric]) / Math.sqrt(maxVal);
      fill.style.width = `${Math.max(12, Math.round(ratio * 100))}%`;

      track.appendChild(fill);
      li.append(top, track);
      FALLBACK_LIST.appendChild(li);
    }
  }

  function activateFallback(reason) {
    if (state.fallbackActive) return;
    state.fallbackActive = true;
    clearTimeout(state.styleGuardTimer);
    clearTimeout(state.revealGraceTimer);
    stopOrbit();
    stopParticles();
    stopBeacons();
    if (state.map) {
      const mapToRemove = state.map;
      state.map = null;
      setTimeout(() => {
        try {
          mapToRemove.remove();
        } catch (_) {
          /* ignore cleanup AbortError */
        }
      }, 0);
    }
    if (LOADING_VEIL) LOADING_VEIL.classList.add("is-hidden");
    HERO_EL.classList.add("is-fallback");
    if (reason && FALLBACK_NOTE) {
      FALLBACK_NOTE.textContent =
        "The interactive 3D map is temporarily unavailable (" +
        reason +
        "). Sample borough totals are shown below.";
    }
    renderFallbackList();
  }

  function supportsWebGL() {
    try {
      const canvas = document.createElement("canvas");
      const gl =
        canvas.getContext("webgl2", {failIfMajorPerformanceCaveat: false}) ||
        canvas.getContext("webgl", {failIfMajorPerformanceCaveat: false}) ||
        canvas.getContext("experimental-webgl");
      return Boolean(gl);
    } catch (_) {
      return false;
    }
  }

  async function fetchJsonWithTimeout(url, timeoutMs) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {signal: controller.signal, mode: "cors"});
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  /* Transform OpenFreeMap Liberty style with Esri World Imagery Satellite + Vector toggle + 3D buildings */
  function transformLibertyStyle(rawStyle, resolvedTileJson) {
    const style = JSON.parse(JSON.stringify(rawStyle));

    if (style.sources && style.sources.ne2_shaded) {
      delete style.sources.ne2_shaded;
    }
    delete style.sprite;

    if (style.sources && style.sources.openmaptiles && resolvedTileJson) {
      const src = {
        type: "vector",
        tiles: resolvedTileJson.tiles,
        minzoom: typeof resolvedTileJson.minzoom === "number" ? resolvedTileJson.minzoom : 0,
        maxzoom: typeof resolvedTileJson.maxzoom === "number" ? resolvedTileJson.maxzoom : 14,
        attribution:
          resolvedTileJson.attribution ||
          '<a href="https://openfreemap.org" target="_blank">OpenFreeMap</a> <a href="https://openmaptiles.org" target="_blank">&copy; OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>'
      };
      if (Array.isArray(resolvedTileJson.bounds)) src.bounds = resolvedTileJson.bounds;
      style.sources.openmaptiles = src;
    }

    style.sources = style.sources || {};
    style.sources["satellite-imagery"] = {
      type: "raster",
      tiles: [
        "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
      ],
      tileSize: 256,
      minzoom: 0,
      maxzoom: 18,
      attribution: "Imagery &copy; Esri, Maxar, Earthstar Geographics"
    };

    /* Neutral-cool directional light preserves true vivid red unresolved pillars and luminous cyan requests */
    style.light = {
      anchor: "viewport",
      color: "#E2F4FF",
      intensity: 0.35,
      position: [1.35, 208, 38]
    };

    style.sky = {
      "sky-color": "#040812",
      "sky-horizon-blend": 0.48,
      "horizon-color": "#0F3554",
      "horizon-fog-blend": 0.84,
      "fog-color": "#071324",
      "fog-ground-blend": 0.92
    };

    const dropLayerPatterns = [
      /^natural_earth$/,
      /^poi_/,
      /^highway-shield/,
      /^road_shield/,
      /^highway-name-path/,
      /^highway-name-minor/,
      /^road_one_way_arrow/,
      /^airport$/,
      /^waterway_line_label$/,
      /^label_village$/,
      /^label_other$/,
      /^label_country/,
      /^label_state$/
    ];

    const transformedLayers = [];
    const vectorFillLayers = [];
    const isSatellite = state.basemap === "satellite";
    let hasBuilding3d = false;

    for (const layer of style.layers || []) {
      const id = layer.id || "";
      if (dropLayerPatterns.some(rx => rx.test(id))) continue;

      layer.paint = layer.paint || {};
      layer.layout = layer.layout || {};

      if (layer.type === "background") {
        layer.paint["background-color"] = "#0F223D";
        transformedLayers.push(layer);
        transformedLayers.push({
          id: "satellite-layer",
          type: "raster",
          source: "satellite-imagery",
          paint: {
            "raster-opacity": isSatellite ? 0.92 : 0,
            "raster-brightness-min": 0.02,
            "raster-brightness-max": 0.68,
            "raster-saturation": -0.2,
            "raster-contrast": 0.16,
            "raster-fade-duration": 220
          }
        });
        continue;
      }

      if (layer.type === "fill") {
        delete layer.paint["fill-pattern"];
        if (id === "water") {
          layer.paint["fill-color"] = "#040A16";
          layer.paint["fill-opacity"] = isSatellite ? 0.46 : 1;
          vectorFillLayers.push({id, vectorOpacity: 1, satOpacity: 0.46});
          transformedLayers.push(layer);
          transformedLayers.push({
            id: "water-shoreline",
            type: "line",
            source: "openmaptiles",
            "source-layer": "water",
            paint: {
              "line-color": "rgba(34, 211, 238, 0.34)",
              "line-width": ["interpolate", ["linear"], ["zoom"], 8, 0.75, 12, 1.25, 15, 1.8]
            }
          });
          continue;
        } else if (
          id === "park" ||
          id.startsWith("landcover_wood") ||
          id.startsWith("landcover_grass") ||
          id.startsWith("landcover_wetland")
        ) {
          layer.paint["fill-color"] = "#0D2C3C";
          if (layer.paint["fill-outline-color"]) {
            layer.paint["fill-outline-color"] = "rgba(45, 212, 191, 0.16)";
          }
          const origOp = typeof layer.paint["fill-opacity"] === "number" ? layer.paint["fill-opacity"] : 1;
          layer.paint["fill-opacity"] = isSatellite ? 0 : origOp;
          vectorFillLayers.push({id, vectorOpacity: origOp, satOpacity: 0});
        } else if (id === "building") {
          layer.paint["fill-color"] = "#132E4F";
          layer.paint["fill-outline-color"] = "rgba(34, 211, 238, 0.22)";
          layer.paint["fill-opacity"] = 0.88;
          layer.minzoom = 12;
          layer.maxzoom = 13.4;
        } else if (id === "aeroway_fill") {
          layer.paint["fill-color"] = "#132B49";
          const origOp = typeof layer.paint["fill-opacity"] === "number" ? layer.paint["fill-opacity"] : 0.7;
          layer.paint["fill-opacity"] = isSatellite ? 0 : origOp;
          vectorFillLayers.push({id, vectorOpacity: origOp, satOpacity: 0});
        } else if (id === "road_area_pattern") {
          layer.paint["fill-color"] = "#142E4E";
          layer.paint["fill-opacity"] = isSatellite ? 0 : 1;
          vectorFillLayers.push({id, vectorOpacity: 1, satOpacity: 0});
        } else {
          layer.paint["fill-color"] = "#122744";
          const origOp = typeof layer.paint["fill-opacity"] === "number" ? layer.paint["fill-opacity"] : 1;
          layer.paint["fill-opacity"] = isSatellite ? 0 : origOp;
          vectorFillLayers.push({id, vectorOpacity: origOp, satOpacity: 0});
        }
        transformedLayers.push(layer);
        continue;
      }

      if (layer.type === "line") {
        delete layer.paint["line-pattern"];
        if (id.startsWith("waterway")) {
          layer.paint["line-color"] = "#07182E";
        } else if (id === "park_outline") {
          layer.paint["line-color"] = "rgba(45, 212, 191, 0.22)";
        } else if (id.startsWith("boundary")) {
          layer.paint["line-color"] = "rgba(34, 211, 238, 0.3)";
        } else if (id.includes("_casing")) {
          layer.paint["line-color"] = "#081426";
          layer.paint["line-opacity"] = 0.72;
        } else if (id.includes("motorway")) {
          layer.paint["line-color"] = "#28749E";
          layer.paint["line-opacity"] = 0.95;
        } else if (id.includes("trunk_primary")) {
          layer.paint["line-color"] = "#1F5B82";
          layer.paint["line-opacity"] = 0.9;
        } else if (id.includes("secondary_tertiary")) {
          layer.paint["line-color"] = "#184668";
          layer.paint["line-opacity"] = 0.84;
        } else if (id.includes("rail")) {
          layer.paint["line-color"] = "#163957";
          layer.paint["line-opacity"] = 0.58;
        } else if (id.startsWith("aeroway")) {
          layer.paint["line-color"] = "#1C456B";
        } else {
          layer.paint["line-color"] = "#143754";
          layer.paint["line-opacity"] = 0.74;
        }
        transformedLayers.push(layer);
        continue;
      }

      if (layer.type === "fill-extrusion" && id === "building-3d") {
        hasBuilding3d = true;
        transformedLayers.push({
          id: "cyber-arterial-glow",
          type: "line",
          source: "openmaptiles",
          "source-layer": "transportation",
          filter: ["in", ["get", "class"], ["literal", ["motorway", "trunk", "primary"]]],
          paint: {
            "line-color": "#22D3EE",
            "line-width": ["interpolate", ["linear"], ["zoom"], 9, 1.5, 12, 3.0, 15, 5.5],
            "line-blur": 3.2,
            "line-opacity": ["interpolate", ["linear"], ["zoom"], 9, 0.11, 12, 0.19, 15, 0.26]
          }
        });

        layer.minzoom = 12;
        layer.paint = {
          "fill-extrusion-color": [
            "interpolate",
            ["linear"],
            ["coalesce", ["get", "render_height"], 14],
            0, "#0A1B32",
            22, "#0E2744",
            60, "#13395E",
            120, "#1A537C",
            220, "#21779C",
            360, "#22C1DC"
          ],
          "fill-extrusion-height": ["coalesce", ["get", "render_height"], 14],
          "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
          "fill-extrusion-opacity": 0.94,
          "fill-extrusion-vertical-gradient": true
        };
        transformedLayers.push(layer);

        transformedLayers.push({
          id: "building-3d-crowns",
          type: "fill-extrusion",
          source: "openmaptiles",
          "source-layer": "building",
          minzoom: 12,
          filter: [
            "all",
            ["!", ["has", "hide_3d"]],
            [">=", ["coalesce", ["get", "render_height"], 0], 85]
          ],
          paint: {
            "fill-extrusion-color": "#22D3EE",
            "fill-extrusion-base": ["-", ["coalesce", ["get", "render_height"], 85], 2.5],
            "fill-extrusion-height": ["+", ["coalesce", ["get", "render_height"], 85], 1.2],
            "fill-extrusion-opacity": 0.45
          }
        });
        continue;
      }

      if (layer.type === "symbol") {
        delete layer.layout["icon-image"];
        delete layer.layout["icon-optional"];
        delete layer.layout["icon-allow-overlap"];
        delete layer.layout["icon-size"];
        delete layer.layout["icon-offset"];
        if (layer.layout["text-field"]) {
          layer.layout["text-field"] = [
            "coalesce",
            ["get", "name:en"],
            ["get", "name_en"],
            ["get", "name:latin"],
            ["get", "name"]
          ];
        }
        layer.paint["text-color"] = "rgba(186, 204, 224, 0.72)";
        layer.paint["text-halo-color"] = "rgba(4, 8, 18, 0.94)";
        layer.paint["text-halo-width"] = 1.5;
        transformedLayers.push(layer);
        continue;
      }

      transformedLayers.push(layer);
    }

    if (!hasBuilding3d && style.sources && style.sources.openmaptiles) {
      transformedLayers.push({
        id: "building-3d",
        type: "fill-extrusion",
        source: "openmaptiles",
        "source-layer": "building",
        minzoom: 12,
        filter: ["!", ["has", "hide_3d"]],
        paint: {
          "fill-extrusion-color": [
            "interpolate",
            ["linear"],
            ["coalesce", ["get", "render_height"], 14],
            0, "#0A1B32",
            60, "#13395E",
            160, "#1D658C",
            320, "#22C1DC"
          ],
          "fill-extrusion-height": ["coalesce", ["get", "render_height"], 14],
          "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
          "fill-extrusion-opacity": 0.94,
          "fill-extrusion-vertical-gradient": true
        }
      });
    }

    state.vectorFillLayers = vectorFillLayers;
    style.layers = transformedLayers;
    return style;
  }

  function getOverviewCamera() {
    const w = window.innerWidth;
    if (w <= 480) return {center: [-73.965, 40.71], zoom: 9.35, pitch: 44, bearing: -18};
    if (w <= 820) return {center: [-73.965, 40.71], zoom: 9.8, pitch: 50, bearing: -20};
    if (w <= 1100) return {center: [-73.965, 40.71], zoom: 10.15, pitch: 56, bearing: -24};
    return {center: [-73.955, 40.708], zoom: 10.45, pitch: 59, bearing: -24};
  }

  function getBoroughCamera(borough) {
    const w = window.innerWidth;
    const zoom = w <= 640 ? 12.6 : 13.4;
    const pitch = w <= 640 ? 48 : 58;
    const bearing = borough.name === "Manhattan" ? -28 : -22;
    return {
      center: [borough.lng, borough.lat + 0.002],
      zoom,
      pitch,
      bearing
    };
  }

  function getExploreSkylineCamera() {
    const w = window.innerWidth;
    return {
      center: [-73.984, 40.746],
      zoom: w <= 640 ? 13.4 : 14.4,
      pitch: w <= 640 ? 50 : 60,
      bearing: -24
    };
  }

  function computeTargetHeights(metric) {
    const maxVal = Math.max(...BOROUGHS.map(b => b[metric]), 1);
    const result = {};
    for (const b of BOROUGHS) {
      const val = Math.max(0, b[metric]);
      const norm = Math.sqrt(val) / Math.sqrt(maxVal);
      result[b.name] = Math.round(MIN_PILLAR_HEIGHT + norm * (MAX_PILLAR_HEIGHT - MIN_PILLAR_HEIGHT));
    }
    return result;
  }

  function makeSquarePolygon(lng, lat, halfMeters) {
    const dLat = halfMeters / 111320;
    const cosLat = Math.max(0.2, Math.cos((lat * Math.PI) / 180));
    const dLng = halfMeters / (111320 * cosLat);
    return [[
      [lng - dLng, lat - dLat],
      [lng + dLng, lat - dLat],
      [lng + dLng, lat + dLat],
      [lng - dLng, lat + dLat],
      [lng - dLng, lat - dLat]
    ]];
  }

  function makeCirclePolygon(lng, lat, radiusMeters, steps = 32) {
    const dLat = radiusMeters / 111320;
    const cosLat = Math.max(0.2, Math.cos((lat * Math.PI) / 180));
    const dLng = radiusMeters / (111320 * cosLat);
    const ring = [];
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      ring.push([lng + Math.cos(a) * dLng, lat + Math.sin(a) * dLat]);
    }
    return [ring];
  }

  const PILLAR_KIND_OFFSETS = {
    "ring-outer": 0,
    "ring-inner": 1,
    "halo": 2,
    "core": 3,
    "cap": 4
  };

  function buildStaticPillarPolygons() {
    const polyFeatures = [];
    for (let i = 0; i < BOROUGHS.length; i++) {
      const b = BOROUGHS[i];
      const baseId = i * 10;
      polyFeatures.push(
        {
          id: baseId + PILLAR_KIND_OFFSETS["ring-outer"],
          type: "Feature",
          properties: {name: b.name, kind: "ring-outer"},
          geometry: {type: "Polygon", coordinates: makeCirclePolygon(b.lng, b.lat, 1650, 32)}
        },
        {
          id: baseId + PILLAR_KIND_OFFSETS["ring-inner"],
          type: "Feature",
          properties: {name: b.name, kind: "ring-inner"},
          geometry: {type: "Polygon", coordinates: makeCirclePolygon(b.lng, b.lat, 1080, 32)}
        },
        {
          id: baseId + PILLAR_KIND_OFFSETS["halo"],
          type: "Feature",
          properties: {name: b.name, kind: "halo"},
          geometry: {type: "Polygon", coordinates: makeSquarePolygon(b.lng, b.lat, 790)}
        },
        {
          id: baseId + PILLAR_KIND_OFFSETS["core"],
          type: "Feature",
          properties: {name: b.name, kind: "core"},
          geometry: {type: "Polygon", coordinates: makeSquarePolygon(b.lng, b.lat, 430)}
        },
        {
          id: baseId + PILLAR_KIND_OFFSETS["cap"],
          type: "Feature",
          properties: {name: b.name, kind: "cap"},
          geometry: {type: "Polygon", coordinates: makeSquarePolygon(b.lng, b.lat, 445)}
        }
      );
    }
    return {type: "FeatureCollection", features: polyFeatures};
  }

  function buildLabelGeoJSON() {
    const labelFeatures = BOROUGHS.map(b => {
      const isActive = state.selectedBorough === b.name || state.hoveredBorough === b.name;
      return {
        type: "Feature",
        properties: {
          name: b.name,
          active: isActive ? 1 : 0,
          labelText:
            state.metric === "requests"
              ? `${b.name}\n${numFmt.format(b.requests)}`
              : `${b.name}\n${numFmt.format(b.unresolved)} open`
        },
        geometry: {type: "Point", coordinates: [b.lng, b.lat - 0.0155]}
      };
    });
    return {type: "FeatureCollection", features: labelFeatures};
  }

  function buildStaticBeaconGeoJSON() {
    const features = CIVIC_BEACONS.map((b, idx) => ({
      id: idx,
      type: "Feature",
      properties: {
        alert: b.alert ? 1 : 0
      },
      geometry: {type: "Point", coordinates: [b.lng, b.lat]}
    }));
    return {type: "FeatureCollection", features};
  }

  function syncPillarFeatureStates(heightsOnly = false) {
    const map = state.map;
    if (!map || !state.styleReady || !map.getSource("borough-pillars-src")) return;
    const isUnresolved = state.metric === "unresolved" ? 1 : 0;

    for (let i = 0; i < BOROUGHS.length; i++) {
      const b = BOROUGHS[i];
      const baseId = i * 10;
      const h = Math.max(0, state.currentHeights[b.name] || 0);
      const haloHeight = h > 0 ? Math.max(240, Math.round(h * 0.24)) : 0;
      const capBase = h > 95 ? h - 85 : 0;
      const capHeight = h > 10 ? h + 32 : 0;

      if (heightsOnly) {
        map.setFeatureState({source: "borough-pillars-src", id: baseId + 2}, {haloHeight});
        map.setFeatureState({source: "borough-pillars-src", id: baseId + 3}, {height: h});
        map.setFeatureState({source: "borough-pillars-src", id: baseId + 4}, {capBase, capHeight});
      } else {
        const active = state.selectedBorough === b.name || state.hoveredBorough === b.name ? 1 : 0;
        map.setFeatureState({source: "borough-pillars-src", id: baseId + 0}, {active, unresolved: isUnresolved});
        map.setFeatureState({source: "borough-pillars-src", id: baseId + 1}, {active, unresolved: isUnresolved});
        map.setFeatureState({source: "borough-pillars-src", id: baseId + 2}, {active, unresolved: isUnresolved, haloHeight});
        map.setFeatureState({source: "borough-pillars-src", id: baseId + 3}, {active, unresolved: isUnresolved, height: h});
        map.setFeatureState({source: "borough-pillars-src", id: baseId + 4}, {active, unresolved: isUnresolved, capBase, capHeight});
      }
    }
  }

  function syncPillarSources(updateLabels = true) {
    const map = state.map;
    if (!map || !state.styleReady) return;
    syncPillarFeatureStates(false);
    if (updateLabels) {
      const labelSrc = map.getSource("borough-labels-src");
      if (labelSrc) labelSrc.setData(buildLabelGeoJSON());
    }
  }

  function animatePillarHeights(targetHeights, durationMs = 700) {
    cancelAnimationFrame(state.pillarAnimRaf);
    if (state.reducedMotion || durationMs <= 0) {
      state.currentHeights = {...targetHeights};
      syncPillarSources(true);
      return;
    }
    const startHeights = {...state.currentHeights};
    let startTime = 0;

    /* Sync metric/active states and labels once upfront, then animate heights at native 60fps via GPU feature-state */
    syncPillarSources(true);

    function step(now) {
      if (!state.map || state.fallbackActive || state.reducedMotion) {
        state.pillarAnimRaf = 0;
        return;
      }
      if (!startTime) startTime = now;
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      for (const b of BOROUGHS) {
        const from = startHeights[b.name] || 0;
        const to = targetHeights[b.name] || 0;
        state.currentHeights[b.name] = from + (to - from) * eased;
      }
      syncPillarFeatureStates(true);
      if (t < 1) {
        state.pillarAnimRaf = requestAnimationFrame(step);
      } else {
        state.currentHeights = {...targetHeights};
        syncPillarFeatureStates(true);
        state.pillarAnimRaf = 0;
      }
    }
    state.pillarAnimRaf = requestAnimationFrame(step);
  }

  function syncBeaconStates(timeSec) {
    const map = state.map;
    if (!map || !state.styleReady || !map.getSource("civic-beacons-src")) return;
    for (let i = 0; i < CIVIC_BEACONS.length; i++) {
      const cycle = (timeSec * 0.42 + CIVIC_BEACONS[i].phase) % 1;
      const radius = 4 + cycle * 15;
      const opacity = Math.max(0, (1 - cycle) * 0.65);
      map.setFeatureState({source: "civic-beacons-src", id: i}, {radius, opacity});
    }
  }

  function startBeacons() {
    if (state.beaconRaf || state.reducedMotion || state.fallbackActive || !state.map || !state.styleReady) return;
    function tick(now) {
      if (!state.inViewport || !state.tabVisible || state.fallbackActive || state.reducedMotion || !state.map) {
        state.beaconRaf = 0;
        return;
      }
      syncBeaconStates(now / 1000);
      state.beaconRaf = requestAnimationFrame(tick);
    }
    state.beaconRaf = requestAnimationFrame(tick);
  }

  function stopBeacons() {
    if (state.beaconRaf) {
      cancelAnimationFrame(state.beaconRaf);
      state.beaconRaf = 0;
    }
  }

  function addBoroughPillarLayers(map) {
    if (map.getSource("borough-pillars-src")) return;

    map.addSource("borough-pillars-src", {type: "geojson", data: buildStaticPillarPolygons()});
    map.addSource("borough-labels-src", {type: "geojson", data: buildLabelGeoJSON()});
    map.addSource("civic-beacons-src", {type: "geojson", data: buildStaticBeaconGeoJSON()});

    const isActiveExpr = ["==", ["coalesce", ["feature-state", "active"], 0], 1];
    const isUnresolvedExpr = ["==", ["coalesce", ["feature-state", "unresolved"], 0], 1];
    const heightExpr = ["coalesce", ["feature-state", "height"], 0];
    const haloHeightExpr = ["coalesce", ["feature-state", "haloHeight"], 0];
    const capBaseExpr = ["coalesce", ["feature-state", "capBase"], 0];
    const capHeightExpr = ["coalesce", ["feature-state", "capHeight"], 0];

    /* Animated neighborhood civic pulse markers */
    map.addLayer({
      id: "civic-beacons-pulse",
      type: "circle",
      source: "civic-beacons-src",
      paint: {
        "circle-radius": ["coalesce", ["feature-state", "radius"], 6],
        "circle-color": "transparent",
        "circle-stroke-width": 1.6,
        "circle-stroke-color": ["case", ["==", ["get", "alert"], 1], "#FF5C6C", "#22D3EE"],
        "circle-stroke-opacity": ["coalesce", ["feature-state", "opacity"], 0.4],
        "circle-pitch-alignment": "map"
      }
    });

    map.addLayer({
      id: "civic-beacons-core",
      type: "circle",
      source: "civic-beacons-src",
      paint: {
        "circle-radius": 3.4,
        "circle-color": ["case", ["==", ["get", "alert"], 1], "#FF6B78", "#67E8F9"],
        "circle-opacity": 0.9,
        "circle-blur": 0.25,
        "circle-pitch-alignment": "map"
      }
    });

    /* Outer illuminated ring */
    map.addLayer({
      id: "borough-ring-outer",
      type: "line",
      source: "borough-pillars-src",
      filter: ["==", ["get", "kind"], "ring-outer"],
      paint: {
        "line-color": [
          "case",
          ["all", isActiveExpr, isUnresolvedExpr], "#FF7A85",
          isActiveExpr, "#67E8F9",
          isUnresolvedExpr, "#FF2E43",
          "#2DD4BF"
        ],
        "line-width": ["case", isActiveExpr, 3.2, 2.2],
        "line-blur": 3,
        "line-opacity": ["case", isActiveExpr, 0.78, 0.42]
      }
    });

    map.addLayer({
      id: "borough-ring-fill",
      type: "fill",
      source: "borough-pillars-src",
      filter: ["==", ["get", "kind"], "ring-inner"],
      paint: {
        "fill-color": [
          "case",
          isUnresolvedExpr, "#FF2E43",
          "#22D3EE"
        ],
        "fill-opacity": ["case", isActiveExpr, 0.24, 0.11]
      }
    });

    map.addLayer({
      id: "borough-ring-inner",
      type: "line",
      source: "borough-pillars-src",
      filter: ["==", ["get", "kind"], "ring-inner"],
      paint: {
        "line-color": [
          "case",
          isActiveExpr, "#FFFFFF",
          isUnresolvedExpr, "#FF4D5E",
          "#22D3EE"
        ],
        "line-width": ["case", isActiveExpr, 2.4, 1.6],
        "line-opacity": ["case", isActiveExpr, 0.95, 0.72]
      }
    });

    /* Zoom-scaled solid 3D pillars: remain visible & well-proportioned when zoomed into any borough */
    map.addLayer({
      id: "borough-pillars-halo",
      type: "fill-extrusion",
      source: "borough-pillars-src",
      filter: ["==", ["get", "kind"], "halo"],
      paint: {
        "fill-extrusion-color": [
          "case",
          ["all", isActiveExpr, isUnresolvedExpr], "#FF5C6C",
          isActiveExpr, "#7CEEFF",
          isUnresolvedExpr, "#FF1E38",
          "#22D3EE"
        ],
        "fill-extrusion-height": [
          "interpolate", ["linear"], ["zoom"],
          10.5, haloHeightExpr,
          12.5, ["*", haloHeightExpr, 0.42],
          14.0, ["*", haloHeightExpr, 0.18],
          15.5, ["*", haloHeightExpr, 0.09]
        ],
        "fill-extrusion-base": 0,
        "fill-extrusion-opacity": 0.28,
        "fill-extrusion-vertical-gradient": true
      }
    });

    map.addLayer({
      id: "borough-pillars-core",
      type: "fill-extrusion",
      source: "borough-pillars-src",
      filter: ["==", ["get", "kind"], "core"],
      paint: {
        "fill-extrusion-color": [
          "case",
          ["all", isActiveExpr, isUnresolvedExpr], "#FF6B78",
          isActiveExpr, "#7CEEFF",
          isUnresolvedExpr, "#FF2438",
          "#22D3EE"
        ],
        "fill-extrusion-height": [
          "interpolate", ["linear"], ["zoom"],
          10.5, heightExpr,
          12.5, ["*", heightExpr, 0.42],
          14.0, ["*", heightExpr, 0.18],
          15.5, ["*", heightExpr, 0.09]
        ],
        "fill-extrusion-base": 0,
        "fill-extrusion-opacity": 0.92,
        "fill-extrusion-vertical-gradient": true
      }
    });

    map.addLayer({
      id: "borough-pillars-cap",
      type: "fill-extrusion",
      source: "borough-pillars-src",
      filter: ["==", ["get", "kind"], "cap"],
      paint: {
        "fill-extrusion-color": [
          "case",
          ["all", isActiveExpr, isUnresolvedExpr], "#FF6B78",
          isActiveExpr, "#FFFFFF",
          isUnresolvedExpr, "#FF5263",
          "#CCFBF1"
        ],
        "fill-extrusion-base": [
          "interpolate", ["linear"], ["zoom"],
          10.5, capBaseExpr,
          12.5, ["*", capBaseExpr, 0.42],
          14.0, ["*", capBaseExpr, 0.18],
          15.5, ["*", capBaseExpr, 0.09]
        ],
        "fill-extrusion-height": [
          "interpolate", ["linear"], ["zoom"],
          10.5, capHeightExpr,
          12.5, ["*", capHeightExpr, 0.42],
          14.0, ["*", capHeightExpr, 0.18],
          15.5, ["*", capHeightExpr, 0.09]
        ],
        "fill-extrusion-opacity": 0.95
      }
    });

    map.addLayer({
      id: "borough-labels",
      type: "symbol",
      source: "borough-labels-src",
      layout: {
        "text-field": ["get", "labelText"],
        "text-size": ["interpolate", ["linear"], ["zoom"], 9, 10.5, 11, 12, 13, 13.5],
        "text-font": ["Noto Sans Bold"],
        "text-anchor": "top",
        "text-allow-overlap": true,
        "text-ignore-placement": false,
        "text-line-height": 1.25
      },
      paint: {
        "text-color": [
          "case",
          ["==", ["get", "active"], 1], "#FFFFFF",
          "#E2E8F0"
        ],
        "text-halo-color": "rgba(4, 8, 18, 0.94)",
        "text-halo-width": 1.8
      }
    });

    syncPillarFeatureStates(false);
    syncBeaconStates(0);
  }

  function showBoroughCard(boroughName) {
    const b = BOROUGHS.find(item => item.name === boroughName);
    if (!b || !CARD_EL) return;
    const pct = unresolvedPct(b);
    CARD_NAME.textContent = b.name;
    CARD_REQUESTS.textContent = numFmt.format(b.requests);
    CARD_UNRESOLVED.textContent = numFmt.format(b.unresolved);
    CARD_PCT.textContent = pct.toFixed(1) + "%";
    const barPct = Math.min(100, Math.max(3, pct));
    CARD_PROGRESS_FILL.style.width = barPct.toFixed(1) + "%";
    CARD_PROGRESSBAR.setAttribute("aria-valuenow", pct.toFixed(1));
    CARD_EL.classList.add("is-visible");
  }

  function hideBoroughCard() {
    if (CARD_EL) CARD_EL.classList.remove("is-visible");
  }

  function ensurePillarsVisibleOnInterrupt() {
    if (state.introActive || !state.introDone) {
      state.introActive = false;
      state.introDone = true;
      animatePillarHeights(computeTargetHeights(state.metric), 800);
      startBeacons();
      resumeParticlesIfAllowed();
    }
  }

  function updateControlStates() {
    const isSat = state.basemap === "satellite";
    const isUnresolved = state.metric === "unresolved";

    if (TOGGLE_REQUESTS) TOGGLE_REQUESTS.setAttribute("aria-pressed", String(!isUnresolved));
    if (TOGGLE_UNRESOLVED) TOGGLE_UNRESOLVED.setAttribute("aria-pressed", String(isUnresolved));
    if (TOGGLE_SATELLITE) TOGGLE_SATELLITE.setAttribute("aria-pressed", String(isSat));
    if (TOGGLE_VECTOR) TOGGLE_VECTOR.setAttribute("aria-pressed", String(!isSat));

    if (LEGEND_SATELLITE) {
      LEGEND_SATELLITE.setAttribute("aria-pressed", String(isSat));
      LEGEND_SATELLITE.classList.toggle("is-active", isSat);
      LEGEND_SATELLITE.classList.toggle("is-inactive", !isSat);
    }
    if (LEGEND_SATELLITE_STATE) {
      LEGEND_SATELLITE_STATE.textContent = isSat ? "Active" : "Off";
    }
    if (LEGEND_VECTOR) {
      LEGEND_VECTOR.setAttribute("aria-pressed", String(!isSat));
      LEGEND_VECTOR.classList.toggle("is-active", !isSat);
      LEGEND_VECTOR.classList.toggle("is-overlay", isSat);
    }
    if (LEGEND_VECTOR_STATE) {
      LEGEND_VECTOR_STATE.textContent = isSat ? "Overlay" : "Active";
    }
    if (LEGEND_PILLARS_SWATCH) {
      LEGEND_PILLARS_SWATCH.classList.toggle("is-unresolved", isUnresolved);
    }
    if (LEGEND_PILLARS_NAME) {
      LEGEND_PILLARS_NAME.textContent = isUnresolved ? "Unresolved Columns" : "311 Request Columns";
    }
    if (LEGEND_PILLARS_META) {
      LEGEND_PILLARS_META.textContent = isUnresolved ? "Open backlog volume" : "Total sample volume";
    }
    if (LEGEND_PILLARS_STATE) {
      LEGEND_PILLARS_STATE.classList.toggle("is-unresolved", isUnresolved);
      LEGEND_PILLARS_STATE.textContent = isUnresolved ? "Open" : "3D";
    }

    for (const btn of BOROUGH_BUTTONS) {
      btn.setAttribute("aria-pressed", String(btn.dataset.borough === state.selectedBorough));
    }

    if (RESET_VIEW_BTN) {
      RESET_VIEW_BTN.hidden = !Boolean(state.selectedBorough || state.exploringCity);
    }
  }

  function setBasemap(nextBasemap) {
    if (state.basemap === nextBasemap) return;
    state.basemap = nextBasemap;
    updateControlStates();
    const map = state.map;
    if (!map || !state.styleReady) return;
    const isSat = nextBasemap === "satellite";
    if (map.getLayer("satellite-layer")) {
      map.setPaintProperty("satellite-layer", "raster-opacity", isSat ? 0.92 : 0);
    }
    for (const entry of state.vectorFillLayers) {
      if (map.getLayer(entry.id)) {
        map.setPaintProperty(entry.id, "fill-opacity", isSat ? entry.satOpacity : entry.vectorOpacity);
      }
    }
  }

  function setMetric(nextMetric) {
    if (state.metric === nextMetric) return;
    state.metric = nextMetric;
    updateControlStates();
    if (state.fallbackActive) {
      renderFallbackList();
      return;
    }
    animatePillarHeights(computeTargetHeights(nextMetric), 680);
  }

  function selectBorough(boroughName, flyCamera = true) {
    const b = BOROUGHS.find(item => item.name === boroughName);
    if (!b) return;
    ensurePillarsVisibleOnInterrupt();
    state.selectedBorough = b.name;
    state.exploringCity = false;
    updateControlStates();
    showBoroughCard(b.name);
    syncPillarSources();

    if (state.map && flyCamera) {
      pauseOrbitAndScheduleResume();
      const target = getBoroughCamera(b);
      if (state.reducedMotion) {
        state.map.jumpTo(target);
      } else {
        state.map.flyTo({
          ...target,
          duration: 1850,
          essential: true,
          curve: 1.35
        });
      }
    }
  }

  function resetToOverview() {
    ensurePillarsVisibleOnInterrupt();
    state.selectedBorough = null;
    state.hoveredBorough = null;
    state.exploringCity = false;
    updateControlStates();
    hideBoroughCard();
    syncPillarSources();

    if (state.map) {
      pauseOrbitAndScheduleResume();
      const overview = getOverviewCamera();
      if (state.reducedMotion) {
        state.map.jumpTo(overview);
      } else {
        state.map.flyTo({
          ...overview,
          duration: 1900,
          essential: true,
          curve: 1.3
        });
      }
    }
  }

  function exploreCitySkyline() {
    if (state.fallbackActive) {
      const intel = document.getElementById("city-intelligence");
      if (intel) intel.scrollIntoView({behavior: state.reducedMotion ? "auto" : "smooth"});
      return;
    }
    ensurePillarsVisibleOnInterrupt();
    state.selectedBorough = null;
    state.exploringCity = true;
    updateControlStates();
    hideBoroughCard();
    syncPillarSources();

    if (state.map) {
      pauseOrbitAndScheduleResume();
      const target = getExploreSkylineCamera();
      if (state.reducedMotion) {
        state.map.jumpTo(target);
      } else {
        state.map.flyTo({
          ...target,
          duration: 2400,
          essential: true,
          curve: 1.35
        });
      }
    }
  }

  function canRunOrbit() {
    return (
      state.map &&
      state.mapRevealed &&
      state.introDone &&
      !state.introActive &&
      !state.fallbackActive &&
      !state.reducedMotion &&
      state.inViewport &&
      state.tabVisible
    );
  }

  function startOrbit() {
    if (state.orbitActive || !canRunOrbit()) return;
    state.orbitActive = true;
    state.orbitLastTs = performance.now();

    function tick(now) {
      if (!state.orbitActive || !canRunOrbit()) {
        state.orbitActive = false;
        state.orbitRaf = 0;
        return;
      }
      const dt = Math.min(0.1, (now - state.orbitLastTs) / 1000);
      state.orbitLastTs = now;
      state.map.setBearing(state.map.getBearing() + ORBIT_DEG_PER_SEC * dt);
      state.orbitRaf = requestAnimationFrame(tick);
    }
    state.orbitRaf = requestAnimationFrame(tick);
  }

  function stopOrbit() {
    state.orbitActive = false;
    if (state.orbitRaf) {
      cancelAnimationFrame(state.orbitRaf);
      state.orbitRaf = 0;
    }
  }

  function pauseOrbitAndScheduleResume() {
    stopOrbit();
    clearTimeout(state.resumeTimer);
    if (state.reducedMotion || state.fallbackActive) return;
    state.resumeTimer = setTimeout(() => {
      if (canRunOrbit()) startOrbit();
    }, ORBIT_RESUME_DELAY_MS);
  }

  /* Moving Ambient Light Trails & Particles */
  let particles = [];

  function initParticles() {
    if (!PARTICLE_CANVAS || state.reducedMotion) return;
    const ctx = PARTICLE_CANVAS.getContext("2d");
    if (!ctx) return;

    function resize() {
      const rect = HERO_EL.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      PARTICLE_CANVAS.width = Math.max(1, Math.floor(rect.width * dpr));
      PARTICLE_CANVAS.height = Math.max(1, Math.floor(rect.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const count = rect.width < 640 ? 14 : 24;
      particles = Array.from({length: count}, (_, i) => ({
        x: Math.random() * rect.width,
        y: Math.random() * rect.height,
        vx: (Math.random() - 0.35) * 0.28 + 0.1,
        vy: -0.15 - Math.random() * 0.22,
        r: 1 + Math.random() * 1.4,
        alpha: 0.14 + Math.random() * 0.26,
        hue: i % 3 === 0 ? "45, 212, 191" : "34, 211, 238",
        len: 14 + Math.random() * 24
      }));
    }

    resize();
    if (state.resizeObserver) state.resizeObserver.disconnect();
    state.resizeObserver = new ResizeObserver(resize);
    state.resizeObserver.observe(HERO_EL);

    function draw() {
      if (state.reducedMotion || state.fallbackActive || !state.inViewport || !state.tabVisible) {
        state.particleRaf = 0;
        return;
      }
      const w = HERO_EL.clientWidth;
      const h = HERO_EL.clientHeight;
      ctx.clearRect(0, 0, w, h);

      for (const p of particles) {
        p.x += p.vx;
        p.y += p.vy;
        if (p.y < -28) {
          p.y = h + 18;
          p.x = Math.random() * w;
        }
        if (p.x > w + 28) p.x = -14;
        if (p.x < -28) p.x = w + 14;

        ctx.beginPath();
        ctx.strokeStyle = `rgba(${p.hue}, ${p.alpha * 0.6})`;
        ctx.lineWidth = p.r * 0.72;
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.vx * p.len * 2.5, p.y - p.vy * p.len * 2.5);
        ctx.stroke();

        ctx.beginPath();
        ctx.fillStyle = `rgba(${p.hue}, ${p.alpha})`;
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }

      state.particleRaf = requestAnimationFrame(draw);
    }

    state.particleRaf = requestAnimationFrame(draw);
  }

  function stopParticles() {
    if (state.particleRaf) {
      cancelAnimationFrame(state.particleRaf);
      state.particleRaf = 0;
    }
  }

  function resumeParticlesIfAllowed() {
    if (!state.particleRaf && !state.reducedMotion && !state.fallbackActive && state.inViewport && state.tabVisible) {
      initParticles();
    }
  }

  /* Subtle Cursor-Based Desktop Parallax on Hero Copy */
  function initHeroParallax() {
    if (!HERO_COPY || window.matchMedia("(pointer: coarse)").matches) return;
    HERO_EL.addEventListener("pointermove", e => {
      if (state.reducedMotion || !state.inViewport || window.innerWidth <= 820) return;
      const rect = HERO_EL.getBoundingClientRect();
      const nx = (e.clientX - rect.left) / rect.width - 0.5;
      const ny = (e.clientY - rect.top) / rect.height - 0.5;
      HERO_COPY.style.transform = `translate3d(${(-nx * 10).toFixed(2)}px, ${(-ny * 8).toFixed(2)}px, 0)`;
    }, {passive: true});

    HERO_EL.addEventListener("pointerleave", () => {
      HERO_COPY.style.transform = "";
    }, {passive: true});
  }

  function wireMapInteractions(map) {
    const interactiveLayers = [
      "borough-pillars-core",
      "borough-pillars-halo",
      "borough-pillars-cap",
      "borough-ring-fill"
    ];

    for (const layerId of interactiveLayers) {
      map.on("mouseenter", layerId, () => {
        map.getCanvas().style.cursor = "pointer";
      });

      map.on("mousemove", layerId, e => {
        const feature = e.features && e.features[0];
        if (!feature) return;
        const name = feature.properties && feature.properties.name;
        if (!name) return;
        if (state.hoveredBorough !== name) {
          state.hoveredBorough = name;
          syncPillarSources();
          if (!state.selectedBorough) showBoroughCard(name);
        }
      });

      map.on("mouseleave", layerId, () => {
        map.getCanvas().style.cursor = "";
        if (state.hoveredBorough) {
          state.hoveredBorough = null;
          syncPillarSources();
          if (!state.selectedBorough) hideBoroughCard();
        }
      });

      map.on("click", layerId, e => {
        const feature = e.features && e.features[0];
        const name = feature && feature.properties && feature.properties.name;
        if (name) selectBorough(name, true);
      });
    }

    const userEvents = ["dragstart", "zoomstart", "rotatestart", "pitchstart", "mousedown", "touchstart", "wheel"];
    for (const ev of userEvents) {
      map.on(ev, e => {
        if (e && e.originalEvent) {
          if (state.introActive) ensurePillarsVisibleOnInterrupt();
          pauseOrbitAndScheduleResume();
        }
      });
    }
  }

  function revealMapAndStartIntro(map) {
    if (state.mapRevealed || state.fallbackActive) return;
    state.mapRevealed = true;
    clearTimeout(state.styleGuardTimer);
    clearTimeout(state.revealGraceTimer);

    HERO_EL.classList.add("is-ready");
    if (LOADING_VEIL) LOADING_VEIL.classList.add("is-hidden");

    if (state.reducedMotion) {
      state.introDone = true;
      state.currentHeights = computeTargetHeights(state.metric);
      syncPillarSources(true);
      return;
    }

    state.introActive = true;
    /* Wait one painted frame so WebGL layers and veil fade commit before t=0 of the column rise */
    requestAnimationFrame(() => {
      if (!state.map || state.fallbackActive || state.reducedMotion) return;
      animatePillarHeights(computeTargetHeights(state.metric), 900);
    });

    const targetCam = getOverviewCamera();
    map.flyTo({
      center: targetCam.center,
      zoom: targetCam.zoom,
      pitch: targetCam.pitch,
      bearing: targetCam.bearing,
      duration: INTRO_FLY_DURATION_MS,
      easing: t => 1 - Math.pow(1 - t, 3),
      essential: true
    });

    map.once("moveend", () => {
      if (!state.introActive) return;
      state.introActive = false;
      state.introDone = true;
      startBeacons();
      initParticles();

      let orbitLaunched = false;
      const launchOrbitOnce = () => {
        if (orbitLaunched) return;
        orbitLaunched = true;
        if (canRunOrbit()) startOrbit();
      };
      if (map.areTilesLoaded()) {
        setTimeout(launchOrbitOnce, 600);
      } else {
        map.once("idle", () => setTimeout(launchOrbitOnce, 350));
        setTimeout(launchOrbitOnce, 2800);
      }
    });
  }

  function retryErroredOpenMapTiles(map, tileRetryCounts) {
    try {
      const caches = map && map.style && map.style.sourceCaches;
      if (!caches) return;
      for (const sourceId of ["openmaptiles", "satellite-imagery"]) {
        const sc = caches[sourceId];
        if (!sc || !sc._tiles) continue;
        for (const key of Object.keys(sc._tiles)) {
          const tile = sc._tiles[key];
          if (!tile || tile.state !== "errored") continue;
          const retryKey = `${sourceId}:${key}`;
          const attempts = tileRetryCounts.get(retryKey) || 0;
          if (attempts >= 3) continue;
          tileRetryCounts.set(retryKey, attempts + 1);
          const delayMs = 700 * Math.pow(2, attempts);
          setTimeout(() => {
            if (state.map !== map || state.fallbackActive) return;
            const current = sc._tiles && sc._tiles[key];
            if (!current || current.state !== "errored") return;
            delete current.actor;
            current.state = "unloaded";
            sc._reloadTile(key, "loading");
          }, delayMs);
        }
      }
    } catch (_) {
      /* ignore internal cache access errors */
    }
  }

  async function initMap() {
    state.fallbackActive = false;
    state.styleReady = false;
    state.mapRevealed = false;
    state.introActive = false;
    state.introDone = false;
    HERO_EL.classList.remove("is-fallback");
    if (LOADING_VEIL) LOADING_VEIL.classList.remove("is-hidden");

    if (!supportsWebGL()) {
      activateFallback("WebGL is unavailable in this browser");
      return;
    }

    if (window.__maplibreJsFailed || typeof window.maplibregl === "undefined") {
      activateFallback("MapLibre GL 4.7.1 could not be loaded from CDN");
      return;
    }

    let rawStyle;
    let tileJson = null;
    try {
      rawStyle = await fetchJsonWithTimeout(STYLE_URL, PROVIDER_TIMEOUT_MS);
    } catch (err) {
      activateFallback(
        err && err.name === "AbortError"
          ? "OpenFreeMap style request timed out"
          : "OpenFreeMap style could not be reached"
      );
      return;
    }

    const vectorUrl = rawStyle && rawStyle.sources && rawStyle.sources.openmaptiles && rawStyle.sources.openmaptiles.url;
    if (vectorUrl) {
      try {
        tileJson = await fetchJsonWithTimeout(vectorUrl, PROVIDER_TIMEOUT_MS);
      } catch (err) {
        activateFallback(
          err && err.name === "AbortError"
            ? "OpenFreeMap tile metadata timed out"
            : "OpenFreeMap vector tile server could not be reached"
        );
        return;
      }
    }

    const transformedStyle = transformLibertyStyle(rawStyle, tileJson);

    const initialCamera = state.reducedMotion
      ? getOverviewCamera()
      : {
          center: [-73.955, 40.708],
          zoom: window.innerWidth <= 640 ? 9.1 : 9.85,
          pitch: window.innerWidth <= 640 ? 40 : 50,
          bearing: -18
        };

    state.styleGuardTimer = setTimeout(() => {
      if (!state.styleReady && !state.mapRevealed) {
        activateFallback("3D renderer did not initialize in time");
      }
    }, PROVIDER_TIMEOUT_MS);

    let map;
    try {
      map = new window.maplibregl.Map({
        container: MAP_CONTAINER,
        style: transformedStyle,
        center: initialCamera.center,
        zoom: initialCamera.zoom,
        pitch: initialCamera.pitch,
        bearing: initialCamera.bearing,
        maxPitch: 65,
        minZoom: 8,
        maxZoom: 17.5,
        maxTileCacheSize: 120,
        maxTileCacheZoomLevels: 6,
        cooperativeGestures: true,
        fadeDuration: 150,
        antialias: window.innerWidth >= 768,
        pixelRatio: Math.min(window.devicePixelRatio || 1, 1.5),
        attributionControl: {compact: true}
      });
    } catch (_) {
      clearTimeout(state.styleGuardTimer);
      activateFallback("WebGL map context could not be created");
      return;
    }

    state.map = map;

    let consecutiveTileErrors = 0;
    let loadedTileCount = 0;
    const tileRetryCounts = new Map();

    map.on("error", e => {
      if (state.fallbackActive) return;
      const err = e && e.error;
      if (err && err.name === "AbortError") return;
      const msg = String(err ? err.message || err : "");
      if (e && (e.sourceId === "openmaptiles" || e.sourceId === "satellite-imagery") && e.tile) {
        retryErroredOpenMapTiles(map, tileRetryCounts);
      }

      const isNetworkFailure =
        (err && typeof err.status === "number" && err.status >= 400) ||
        /failed to fetch|networkerror|err_internet|load failed|cors/i.test(msg);

      if (e && e.sourceId !== "satellite-imagery" && loadedTileCount === 0 && !state.mapRevealed && isNetworkFailure) {
        consecutiveTileErrors++;
        if (consecutiveTileErrors >= 4) {
          activateFallback("vector map tiles could not be loaded");
        }
      }
    });

    function onStyleReady() {
      if (state.styleReady || state.fallbackActive) return;
      state.styleReady = true;
      clearTimeout(state.styleGuardTimer);

      addBoroughPillarLayers(map);
      wireMapInteractions(map);
      map.resize();

      if ("ResizeObserver" in window) {
        const mapResizeObs = new ResizeObserver(() => {
          if (state.map === map && !state.fallbackActive) {
            try { map.resize(); } catch (_) { /* ignore */ }
          }
        });
        mapResizeObs.observe(HERO_EL);
        state.mapResizeObserver = mapResizeObs;
      }

      state.revealGraceTimer = setTimeout(() => {
        if (!state.mapRevealed && !state.fallbackActive) {
          revealMapAndStartIntro(map);
        }
      }, 2600);
    }

    map.on("style.load", onStyleReady);
    if (map.isStyleLoaded()) onStyleReady();

    map.on("sourcedata", e => {
      if (state.fallbackActive) return;
      if (e && e.sourceId === "openmaptiles" && e.tile && e.tile.state === "loaded") {
        loadedTileCount++;
        if (loadedTileCount >= 4 && state.styleReady && !state.mapRevealed) {
          revealMapAndStartIntro(map);
        }
      }
    });

    map.on("moveend", () => {
      if (!state.fallbackActive) {
        retryErroredOpenMapTiles(map, tileRetryCounts);
      }
    });

    map.once("load", () => {
      if (state.fallbackActive) return;
      if (!state.styleReady) onStyleReady();
      revealMapAndStartIntro(map);
    });
  }

  /* Controls & Keyboard */
  if (TOGGLE_REQUESTS) TOGGLE_REQUESTS.addEventListener("click", () => setMetric("requests"));
  if (TOGGLE_UNRESOLVED) TOGGLE_UNRESOLVED.addEventListener("click", () => setMetric("unresolved"));
  if (TOGGLE_SATELLITE) TOGGLE_SATELLITE.addEventListener("click", () => setBasemap("satellite"));
  if (TOGGLE_VECTOR) TOGGLE_VECTOR.addEventListener("click", () => setBasemap("vector"));
  if (LEGEND_SATELLITE) LEGEND_SATELLITE.addEventListener("click", () => setBasemap("satellite"));
  if (LEGEND_VECTOR) LEGEND_VECTOR.addEventListener("click", () => setBasemap("vector"));

  for (const btn of BOROUGH_BUTTONS) {
    btn.addEventListener("click", () => {
      const name = btn.dataset.borough;
      if (state.selectedBorough === name) resetToOverview();
      else selectBorough(name, true);
    });

    btn.addEventListener("focus", () => {
      if (!state.selectedBorough && !state.fallbackActive) {
        state.hoveredBorough = btn.dataset.borough;
        syncPillarSources();
        showBoroughCard(btn.dataset.borough);
      }
    });

    btn.addEventListener("blur", () => {
      if (!state.selectedBorough && state.hoveredBorough === btn.dataset.borough) {
        state.hoveredBorough = null;
        syncPillarSources();
        hideBoroughCard();
      }
    });
  }

  if (RESET_VIEW_BTN) RESET_VIEW_BTN.addEventListener("click", resetToOverview);
  if (CARD_RESET_BTN) CARD_RESET_BTN.addEventListener("click", resetToOverview);
  if (CARD_CLOSE_BTN) {
    CARD_CLOSE_BTN.addEventListener("click", () => {
      state.selectedBorough = null;
      state.hoveredBorough = null;
      updateControlStates();
      hideBoroughCard();
      syncPillarSources();
    });
  }
  if (EXPLORE_BTN) EXPLORE_BTN.addEventListener("click", exploreCitySkyline);
  if (FALLBACK_RETRY_BTN) FALLBACK_RETRY_BTN.addEventListener("click", () => initMap());

  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && (state.selectedBorough || (CARD_EL && CARD_EL.classList.contains("is-visible")))) {
      resetToOverview();
    }
  });

  if ("IntersectionObserver" in window) {
    state.intersectionObserver = new IntersectionObserver(
      entries => {
        const entry = entries[0];
        state.inViewport = Boolean(entry && entry.isIntersecting);
        if (!state.inViewport) {
          stopOrbit();
          stopParticles();
          stopBeacons();
        } else {
          if (canRunOrbit()) startOrbit();
          resumeParticlesIfAllowed();
          if (state.introDone) startBeacons();
        }
      },
      {threshold: 0.08}
    );
    state.intersectionObserver.observe(HERO_EL);
  }

  document.addEventListener("visibilitychange", () => {
    state.tabVisible = !document.hidden;
    if (!state.tabVisible) {
      stopOrbit();
      stopParticles();
      stopBeacons();
    } else {
      if (canRunOrbit()) startOrbit();
      resumeParticlesIfAllowed();
      if (state.introDone) startBeacons();
    }
  });

  const handleReducedMotionChange = e => {
    state.reducedMotion = e.matches;
    if (state.reducedMotion) {
      stopOrbit();
      stopParticles();
      stopBeacons();
      if (HERO_COPY) HERO_COPY.style.transform = "";
      if (state.map && state.mapRevealed) {
        state.introActive = false;
        state.introDone = true;
        state.map.jumpTo(getOverviewCamera());
        state.currentHeights = computeTargetHeights(state.metric);
        syncPillarSources();
      }
    } else {
      if (canRunOrbit()) startOrbit();
      resumeParticlesIfAllowed();
      if (state.introDone) startBeacons();
    }
  };

  if (typeof reducedMotionQuery.addEventListener === "function") {
    reducedMotionQuery.addEventListener("change", handleReducedMotionChange);
  }

  window.addEventListener("pagehide", () => {
    clearTimeout(state.styleGuardTimer);
    clearTimeout(state.revealGraceTimer);
    clearTimeout(state.resumeTimer);
    cancelAnimationFrame(state.pillarAnimRaf);
    stopOrbit();
    stopParticles();
    stopBeacons();
    if (state.intersectionObserver) state.intersectionObserver.disconnect();
    if (state.resizeObserver) state.resizeObserver.disconnect();
    if (state.mapResizeObserver) state.mapResizeObserver.disconnect();
  });

  /* Public cross-section bridge for City Intelligence & Intro handoff */
  window.City311Map = {
    focusBorough(name) {
      HERO_EL.scrollIntoView({behavior: state.reducedMotion ? "auto" : "smooth"});
      setTimeout(() => selectBorough(name, true), state.reducedMotion ? 0 : 350);
    },
    updateBoroughTotals(boroughMap) {
      if (!boroughMap) return;
      let changed = false;
      for (const b of BOROUGHS) {
        const entry = boroughMap[b.name];
        if (entry && typeof entry.requests === "number") {
          if (b.requests !== entry.requests || b.unresolved !== entry.unresolved) {
            b.requests = entry.requests;
            b.unresolved = entry.unresolved;
            changed = true;
          }
        }
      }
      if (!changed) return;
      renderAccessibleTable();
      renderFallbackList();
      if (state.styleReady && state.introDone) {
        animatePillarHeights(computeTargetHeights(state.metric), 450);
      }
    }
  };

  renderAccessibleTable();
  renderFallbackList();
  updateControlStates();
  initHeroParallax();

  function bootAfterPaint() {
    requestAnimationFrame(() => {
      setTimeout(() => {
        if (window.__maplibreJsFailed) {
          activateFallback("MapLibre GL 4.7.1 script failed to load");
          return;
        }
        if (typeof window.maplibregl !== "undefined") {
          initMap();
          return;
        }
        const scriptEl = document.getElementById("maplibre-js");
        let started = false;
        const tryStart = () => {
          if (started) return;
          started = true;
          initMap();
        };
        if (scriptEl) {
          scriptEl.addEventListener("load", tryStart, {once: true});
          scriptEl.addEventListener("error", () => activateFallback("MapLibre GL 4.7.1 script failed to load"), {once: true});
        }
        setTimeout(() => {
          if (!started) {
            if (typeof window.maplibregl !== "undefined") tryStart();
            else activateFallback("MapLibre GL 4.7.1 script timed out");
          }
        }, PROVIDER_TIMEOUT_MS);
      }, 0);
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bootAfterPaint, {once: true});
  } else {
    bootAfterPaint();
  }
})();
