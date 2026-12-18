import { supabase } from "./supabase";

// Log Aktivitas: mencatat login, buka aplikasi, logout, dan login gagal.
// Kegagalan mencatat tidak boleh mengganggu pemakaian aplikasi.

const DEVICE_KEY = "ccbox_device_id";
const LAST_ACTIVE_KEY = "ccbox_last_active_at";
export const OPEN_GAP_MS = 30 * 60 * 1000;

function randomId() {
  if (window.crypto?.randomUUID) return window.crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export function getDeviceId() {
  try {
    let id = localStorage.getItem(DEVICE_KEY);
    if (!id) {
      id = randomId();
      localStorage.setItem(DEVICE_KEY, id);
    }
    return id;
  } catch {
    return null;
  }
}

function osFromUserAgent(ua) {
  let m = ua.match(/Android\s([\d.]+)/i);
  if (m) return `Android ${m[1].split(".")[0]}`;
  m = ua.match(/(?:iPhone|iPad|iPod).*?OS\s(\d+)/i);
  if (m) return `iOS ${m[1]}`;
  if (/Windows/i.test(ua)) return "Windows";
  if (/Mac OS X/i.test(ua)) return "macOS";
  if (/Linux/i.test(ua)) return "Linux";
  return "";
}

function browserFromUserAgent(ua) {
  const rules = [
    [/EdgA?\/(\d+)/, "Edge"],
    [/SamsungBrowser\/(\d+)/, "Samsung Internet"],
    [/OPR\/(\d+)/, "Opera"],
    [/Firefox\/(\d+)/, "Firefox"],
    [/Chrome\/(\d+)/, "Chrome"],
    [/Version\/(\d+).*Safari/, "Safari"],
  ];
  for (const [re, name] of rules) {
    const m = ua.match(re);
    if (m) return `${name} ${m[1]}`;
  }
  return "";
}

function modelFromUserAgent(ua) {
  const m = ua.match(/Android[^;)]*;\s*([^;)]+?)(?:\s+Build\/[^;)]*)?\)/i);
  const model = m?.[1]?.trim();
  if (!model || model === "K" || /^wv$/i.test(model)) return "";
  return model;
}

let cachedInfo = null;

export async function getDeviceInfo() {
  if (cachedInfo) return cachedInfo;
  const ua = navigator.userAgent || "";
  let model = modelFromUserAgent(ua);
  let os = osFromUserAgent(ua);
  let browser = browserFromUserAgent(ua);

  try {
    const uad = navigator.userAgentData;
    if (uad?.getHighEntropyValues) {
      const hi = await uad.getHighEntropyValues(["model", "platformVersion", "fullVersionList"]);
      if (hi.model) model = hi.model;
      const major = Number(String(hi.platformVersion || "").split(".")[0]);
      if (hi.platform === "Android" && major) os = `Android ${major}`;
      if (hi.platform === "Windows" && major) os = major >= 13 ? "Windows 11" : "Windows 10";
      const brand = (hi.fullVersionList || uad.brands || [])
        .find((b) => !/not.?a.?brand|chromium/i.test(b.brand));
      if (brand) {
        const name = brand.brand.replace(/^Google\s+/, "").replace(/^Microsoft\s+/, "");
        browser = `${name} ${String(brand.version).split(".")[0]}`;
      }
    }
  } catch {
    // Pakai hasil dari userAgent.
  }

  cachedInfo = { model, os, browser, userAgent: ua };
  return cachedInfo;
}

async function deviceParams() {
  const info = await getDeviceInfo();
  return {
    p_device_id: getDeviceId(),
    p_model: info.model || null,
    p_os: info.os || null,
    p_browser: info.browser || null,
    p_user_agent: info.userAgent || null,
  };
}

export function markActive() {
  try {
    localStorage.setItem(LAST_ACTIVE_KEY, String(Date.now()));
  } catch {
    // abaikan
  }
}

function lastActive() {
  try {
    return Number(localStorage.getItem(LAST_ACTIVE_KEY)) || 0;
  } catch {
    return 0;
  }
}

export async function logActivity(event) {
  try {
    if (event !== "logout") markActive();
    const { error } = await supabase.rpc("log_app_activity", { p_event: event, ...(await deviceParams()) });
    if (error) console.warn("Log aktivitas gagal:", error.message);
  } catch (error) {
    console.warn("Log aktivitas gagal:", error?.message);
  }
}

// "Buka aplikasi": dicatat jika aplikasi tidak dipakai selama 30 menit atau lebih.
export function logOpenIfIdle() {
  if (Date.now() - lastActive() < OPEN_GAP_MS) {
    markActive();
    return;
  }
  logActivity("open");
}

export async function logFailedLogin(username) {
  try {
    const { error } = await supabase.rpc("log_failed_login", { p_username: username, ...(await deviceParams()) });
    if (error) console.warn("Log login gagal tidak tercatat:", error.message);
  } catch (error) {
    console.warn("Log login gagal tidak tercatat:", error?.message);
  }
}
