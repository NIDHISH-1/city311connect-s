import assert from "node:assert/strict";

const elements = new Map();
function makeEl(tag, id = "") {
  const listeners = new Map();
  const classes = new Set();
  const el = {
    tagName: tag.toUpperCase(),
    id,
    value: "",
    textContent: "",
    hidden: false,
    disabled: false,
    files: [],
    options: [],
    children: [],
    attributes: {},
    style: {},
    className: "",
    classList: {
      add: c => classes.add(c),
      remove: c => classes.delete(c),
      toggle: (c, force) => {
        if (force === undefined) {
          if (classes.has(c)) classes.delete(c); else classes.add(c);
        } else if (force) classes.add(c);
        else classes.delete(c);
      },
      contains: c => classes.has(c),
    },
    setAttribute(k, v) { this.attributes[k] = String(v); },
    removeAttribute(k) { delete this.attributes[k]; },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    async dispatch(type, extra = {}) {
      const event = {
        preventDefault() {},
        stopPropagation() {},
        target: el,
        ...extra,
      };
      for (const fn of listeners.get(type) || []) await fn(event);
    },
    replaceChildren(...nodes) {
      this.children = nodes;
      if (this.tagName === "SELECT") {
        this.options = nodes;
        this.value = nodes[0]?.value ?? "";
      }
    },
    add(opt) {
      this.options.push(opt);
      this.children.push(opt);
    },
    append(...nodes) { this.children.push(...nodes); },
    focus() {},
    scrollIntoView() {},
  };
  return el;
}

const getId = id => {
  if (!elements.has(id)) {
    const tag = ["report-category", "fallback-borough", "reports-status-filter"].includes(id) ? "select" : "div";
    elements.set(id, makeEl(tag, id));
  }
  return elements.get(id);
};

globalThis.sessionStorage = {
  getItem: key => key === "city311_resident_session"
    ? JSON.stringify({userId: "res-test", name: "Maya Lin", email: "maya@example.org"})
    : null,
  setItem() {},
  removeItem() {},
};

globalThis.window = {
  __leafletFailed: true,
  location: {replace() {}, assign() {}},
  addEventListener() {},
};

globalThis.document = {
  getElementById: getId,
  createElement: tag => makeEl(tag),
};

globalThis.Option = class Option {
  constructor(text, value) { this.text = text; this.value = value; }
};

globalThis.URL = {
  createObjectURL: () => "blob:mock-url",
  revokeObjectURL() {},
};

// Minimal IndexedDB mock so initial renderMyReports() resolves empty array cleanly
globalThis.indexedDB = {
  open() {
    const req = {};
    queueMicrotask(() => {
      const db = {
        objectStoreNames: {contains: () => true},
        transaction() {
          return {
            objectStore() {
              return {
                getAll() {
                  const r = {};
                  queueMicrotask(() => { r.result = []; r.onsuccess?.(); });
                  return r;
                },
              };
            },
          };
        },
      };
      req.result = db;
      req.onsuccess?.();
    });
    return req;
  },
};

await import("../resident.js");
await new Promise(resolve => setTimeout(resolve, 25));

// 1. Blocked Leaflet triggers location fallback UI cleanly
assert.equal(getId("map-container").hidden, true);
assert.equal(getId("location-fallback").hidden, false);
assert.match(getId("location-status").textContent, /fallback/i);

// Changing fallback borough updates approximate borough and coordinates
getId("fallback-borough").value = "QUEENS";
await getId("fallback-borough").dispatch("change");
assert.equal(getId("approx-borough").textContent, "Approximate borough: QUEENS");
assert.match(getId("coord-readout").textContent, /40\.72820, -73\.79490/);

// Invalid out-of-bounds manual coordinate shows location error
getId("fallback-lat").value = "41.5000";
await getId("fallback-lat").dispatch("input");
assert.equal(getId("location-error").hidden, false);
assert.match(getId("location-error").textContent, /NYC bounds/i);

// 2. Photo input rejects PDF cleanly
await getId("photo-input").dispatch("change", {
  target: {
    files: [{name: "invalid-doc.pdf", type: "application/pdf", size: 4096}],
    value: "C:\\fakepath\\invalid-doc.pdf",
  },
});
assert.equal(getId("media-error").hidden, false);
assert.match(getId("media-error").textContent, /not a supported image/i);

// 3. Video input rejects 20 MB MP4 cleanly (> 15 MB limit)
await getId("video-input").dispatch("change", {
  target: {
    files: [{name: "too-big.mp4", type: "video/mp4", size: 20 * 1024 * 1024}],
    value: "C:\\fakepath\\too-big.mp4",
  },
});
assert.equal(getId("media-error").hidden, false);
assert.match(getId("media-error").textContent, /15 MB/);

console.log("RESIDENT DOM FALLBACK AND MEDIA TESTS PASSED");
