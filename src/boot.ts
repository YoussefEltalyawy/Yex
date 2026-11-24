// Runs before React to avoid a theme, palette, or window-material flash.
const pref = localStorage.getItem("yex-theme") || "system";
const dark = pref === "dark" || (pref === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
const mat = localStorage.getItem("yex-material") || "mica";
const tint = localStorage.getItem("yex-acrylic-tint") || "0.38";
const pal = localStorage.getItem("yex-palette") || "classic";
document.documentElement.classList.toggle("dark", dark);
document.documentElement.dataset.material = mat;
document.documentElement.dataset.palette = pal;
document.documentElement.style.setProperty("--acrylic-alpha", tint);
if ("__TAURI_INTERNALS__" in window) document.documentElement.classList.add("tauri");
