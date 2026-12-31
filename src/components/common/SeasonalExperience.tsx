"use client";

import * as React from "react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

export type SeasonTheme = "default" | "christmas" | "new-year";

const STORAGE_KEY = "afroza-season-theme";
const EFFECTS_KEY = "afroza-season-effects";
const WISHES_KEY = "afroza-new-year-wishes";
const MONO_MODE_KEY = "afroza-mono-mode";
export const MONO_MODE_EVENT = "afroza:mono-mode-change";
const THEME_EVENT = "afroza:season-theme-change";

function getDoualaDate(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Douala",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).formatToParts(date);
  const read = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return { day: read("day"), month: read("month"), year: read("year") };
}

/** Thème automatique selon la date locale de Douala. */
export function getAutomaticSeasonTheme(): SeasonTheme {
  const { day, month } = getDoualaDate();
  if (month === 12 && day >= 15 && day <= 26) return "christmas";
  if ((month === 12 && day >= 27) || (month === 1 && day <= 5)) return "new-year";
  return "default";
}

function isSeasonTheme(value: string | null): value is SeasonTheme {
  return value === "default" || value === "christmas" || value === "new-year";
}

function readStorage(key: string) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string | null) {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // Stockage désactivé : le calendrier automatique reste disponible.
  }
  window.dispatchEvent(new Event(THEME_EVENT));
}

function getClientTheme(): SeasonTheme {
  // ?theme=christmas | new-year | default : prévisualisation.
  const query = new URLSearchParams(window.location.search).get("theme");
  if (isSeasonTheme(query)) return query;
  const stored = readStorage(STORAGE_KEY);
  return isSeasonTheme(stored) ? stored : getAutomaticSeasonTheme();
}

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(THEME_EVENT, onChange);
  const timer = window.setInterval(onChange, 60_000); // changement de date
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(THEME_EVENT, onChange);
    window.clearInterval(timer);
  };
}

function subscribeMonoMode(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(MONO_MODE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(MONO_MODE_EVENT, onChange);
  };
}

export function getMonoMode() {
  return readStorage(MONO_MODE_KEY) === "dark" ? "dark" : "light";
}

export function setMonoMode(mode: "light" | "dark") {
  try {
    window.localStorage.setItem(MONO_MODE_KEY, mode);
  } catch {
    // La préférence reste temporaire si le stockage est indisponible.
  }
  window.dispatchEvent(new Event(MONO_MODE_EVENT));
}

export function setSeasonTheme(theme: SeasonTheme) {
  writeStorage(STORAGE_KEY, theme);
}

export function resetSeasonTheme() {
  writeStorage(STORAGE_KEY, null);
}

// Le serveur rend toujours "default" : pas d'erreur d'hydratation sur un build statique.
const useSeasonTheme = () =>
  useSyncExternalStore(subscribe, getClientTheme, (): SeasonTheme => "default");

const REDUCED = "(prefers-reduced-motion: reduce)";
function subscribeMotion(onChange: () => void) {
  const media = window.matchMedia(REDUCED);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

function subscribeClock(onChange: () => void) {
  const timer = window.setInterval(onChange, 1000);
  return () => window.clearInterval(timer);
}

type SavedWish = { text: string; year: number; expiresAt: number };

function readWishes(year: number): SavedWish[] {
  try {
    const wishes = JSON.parse(window.localStorage.getItem(WISHES_KEY) || "[]") as SavedWish[];
    return wishes.filter((wish) => wish.year === year && wish.expiresAt > Date.now());
  } catch {
    return [];
  }
}

function saveWish(text: string, year: number, expiresAt: number) {
  try {
    const wishes = readWishes(year);
    wishes.push({ text, year, expiresAt });
    window.localStorage.setItem(WISHES_KEY, JSON.stringify(wishes));
  } catch {
    // Le rendu courant reste disponible si le stockage est bloqué.
  }
}

const MINI_KEY = "afroza-season-mini";
const OPEN_EVENT = "afroza:open-night";
const pad = (n: number) => String(n).padStart(2, "0");
let preview: number | null | undefined;

// ?countdown=15 : répétition de minuit.
function getPreview() {
  if (preview === undefined) {
    const s = Number(new URLSearchParams(window.location.search).get("countdown"));
    preview = s > 0 ? Date.now() + s * 1000 : null;
  }
  return preview;
}

/** Une seule source de vérité pour tous les décomptes (heure de Douala, UTC+1). */
function useFete() {
  const theme = useSeasonTheme();
  const now = useSyncExternalStore(subscribeClock, () => Math.floor(Date.now() / 1000) * 1000, () => 0);
  const effects = useSyncExternalStore(subscribe, () => readStorage(EFFECTS_KEY) !== "off", () => true);
  const reduced = useSyncExternalStore(subscribeMotion, () => window.matchMedia(REDUCED).matches, () => false);
  let remaining = 0, year = 0, toXmas = false, celebrating = false, celebrationEndsAt = 0;
  if (now) {
    const d = getDoualaDate(new Date(now));
    const test = getPreview();
    const january = d.month === 1 && test === null;
    toXmas = theme === "christmas" && d.month === 12 && d.day < 25 && test === null;
    year = january ? d.year : d.year + 1;
    const target = test ?? Date.UTC(d.year, january ? 0 : (toXmas ? 11 : 12), toXmas ? 25 : 1) - 3_600_000;
    remaining = january ? 0 : Math.max(0, target - now);
    celebrationEndsAt = target + 30 * 60_000;
    celebrating = theme === "new-year" && (january || test !== null) && now >= target && now < target + 30 * 60_000;
  }
  const total = Math.floor(remaining / 1000);
  const units: [number, string][] = [
    [Math.floor(total / 86400), "j"], [Math.floor(total / 3600) % 24, "h"],
    [Math.floor(total / 60) % 60, "min"], [total % 60, "s"],
  ];
  const label = toXmas ? "Noël dans" : remaining ? `${year} dans` : `Bonne année ${year}`;
  return { theme, now, remaining, year, label, units, effects, celebrating, celebrationEndsAt, animate: effects && !reduced, active: now > 0 && theme !== "default" };
}

function Digits({ units }: { units: [number, string][] }) {
  return (
    <span className="seasonal-digits" role="timer">
      {units.filter(([v, u]) => u !== "j" || v > 0).map(([v, u]) => (
        <span key={u}><b key={v}>{pad(v)}</b><small>{u}</small></span>
      ))}
    </span>
  );
}

export function SeasonalExperience({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  const fete = useFete();
  const { theme, remaining, year, label, units, effects, animate, celebrating, celebrationEndsAt, active } = fete;
  const monoMode = useSyncExternalStore(subscribeMonoMode, getMonoMode, () => "light");
  const [open, setOpen] = useState(false);
  const mini = useSyncExternalStore(subscribe, () => readStorage(MINI_KEY) === "1", () => false);
  const sky = useRef<SkyApi | null>(null);
  const autoOpened = useRef(false);

  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener(OPEN_EVENT, show);
    return () => window.removeEventListener(OPEN_EVENT, show);
  }, []);

  // Les dix dernières secondes ouvrent la scène, une seule fois.
  useEffect(() => {
    if (theme === "new-year" && remaining > 0 && remaining <= 10_000 && !autoOpened.current) {
      autoOpened.current = true;
      setOpen(true);
    }
  }, [theme, remaining]);

  // Le décompte reste visible jusque dans l’onglet du navigateur.
  useEffect(() => {
    const base = document.title.replace(/^(\d+j )?\d\d:\d\d:\d\d \| /, "");
    if (!active || !remaining) { document.title = base; return; }
    const [d, h, m, s] = units.map(([v]) => v);
    document.title = `${d ? `${d}j ` : ""}${pad(h)}:${pad(m)}:${pad(s)} | ${base}`;
  });

  const zero = celebrating;

  return (
    <div
      className={`seasonal-shell ${className} ${monoMode === "dark" ? "monochrome-site" : ""}`.trim()}
      data-season-theme={theme}
      data-mono-mode={monoMode}
    >
      {children}
      {active && (
        <>
          {effects && !open && (remaining > 0 || celebrating) && <Sky theme={theme} animate={animate} zero={celebrating} year={year} celebrationEndsAt={celebrationEndsAt} api={sky} />}
          <aside className="seasonal-dock" data-mini={mini} aria-label="Décompte des fêtes"
            style={{ "--fuse": `${100 - Math.min(100, remaining / 864_000)}%` } as React.CSSProperties}>
            <button type="button" className="seasonal-dock-main" onClick={() => setOpen(true)} title="Ouvrir la scène de fête">
              <span className="seasonal-label">{label}</span>
              {remaining > 0 && <Digits units={units} />}
            </button>
            <button type="button" className="seasonal-icon" aria-pressed={effects} aria-label="Effets visuels"
              onClick={() => writeStorage(EFFECTS_KEY, effects ? "off" : "on")}>✦</button>
            <button type="button" className="seasonal-icon" aria-label={mini ? "Agrandir le décompte" : "Réduire le décompte"}
              onClick={() => writeStorage(MINI_KEY, mini ? "0" : "1")}>{mini ? "+" : "−"}</button>
          </aside>
          {open && <Night {...fete} zero={zero} onClose={() => setOpen(false)} />}
        </>
      )}
    </div>
  );
}

/* ---------- La scène plein écran ---------- */

function Night({ theme, remaining, year, label, units, effects, animate, zero, celebrationEndsAt, onClose }:
  ReturnType<typeof useFete> & { zero: boolean; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const sky = useRef<SkyApi | null>(null);
  const [ready, setReady] = useState(false);
  const [wish, setWish] = useState("");
  const [note, setNote] = useState("");

  useEffect(() => {
    dialog.current?.showModal();
    setReady(true);
  }, []);

  const send = (text: string) => {
    if (!text.trim()) return;
    setWish(text);
    sky.current?.write(text.trim());
    setNote("Votre vœu brille dans le ciel. Il reste sur cet appareil.");
  };
  const share = async () => {
    const text = `Bonnes fêtes ! ${wish ? `Mon vœu pour ${year} : ${wish}. ` : ""}${window.location.origin}`;
    try {
      if (navigator.share) await navigator.share({ text });
      else { await navigator.clipboard.writeText(text); setNote("Message copié."); }
    } catch {
      setNote("Partage annulé.");
    }
  };

  return (
    <dialog ref={dialog} className="seasonal-night" onClose={onClose} aria-label="Scène de fête">
      {ready && effects && <Sky modal theme={theme} animate={animate} zero={zero} year={year} celebrationEndsAt={celebrationEndsAt} api={sky} />}
      <button type="button" className="seasonal-button seasonal-close" onClick={() => dialog.current?.close()}>Retour au site</button>
      <div className="seasonal-stage">
        <p className="seasonal-title">{label}</p>
        {remaining > 0 && <Digits units={units} />}
        <p className="seasonal-text">{remaining > 0 ? "Minuit, heure de Douala." : "Que vos projets prennent leur envol."}</p>
        {animate && (
          <form onSubmit={(e) => { e.preventDefault(); send(wish); }}>
            <input value={wish} onChange={(e) => setWish(e.target.value)} maxLength={16}
              placeholder={`Votre vœu pour ${year}`} aria-label={`Votre vœu pour ${year}`} />
            <button className="seasonal-button seasonal-button--main">Écrire dans le ciel</button>
          </form>
        )}
        <div className="seasonal-actions">
          {animate && ["Santé", "Réussite", "Paix"].map((w) => (
            <button type="button" key={w} className="seasonal-button" onClick={() => send(w)}>{w}</button>
          ))}
          {animate && <button type="button" className="seasonal-button" onClick={() => sky.current?.celebrate()}>Feu d’artifice</button>}
          <button type="button" className="seasonal-button" onClick={share}>Partager mes vœux</button>
        </div>
        <p className="seasonal-text" role="status">{note}</p>
      </div>
    </dialog>
  );
}

/* ---------- Le ciel ---------- */

const COLORS = ["#18CDC4", "#F2C66D", "#E36217", "#5B8CFF", "#FFF4DC"];
type Spark = { x: number; y: number; vx: number; vy: number; life: number; color: string; tx?: number; ty?: number };
type SkyApi = { celebrate: () => void; write: (text: string, persist?: boolean) => void };

function Sky({ theme, animate, zero, year, celebrationEndsAt, modal = false, api }: {
  theme: SeasonTheme; animate: boolean; zero: boolean; year: number; modal?: boolean;
  celebrationEndsAt: number;
  api: React.MutableRefObject<SkyApi | null>;
}) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!animate) return;
    const canvas = ref.current!;
    const ctx = canvas.getContext("2d")!;
    const host: HTMLElement = modal ? canvas.parentElement! : document.body;
    let width = 0, height = 0, frame = 0, last = performance.now();
    const sparks: Spark[] = [];
    const rockets: { x: number; y: number; end: number; color: string }[] = [];
    const timers: number[] = [];
    const intervals: number[] = [];
    const savedWishes = readWishes(year);
    const motes = Array.from({ length: modal ? 90 : 48 }, () => [Math.random(), Math.random(), 0.7 + Math.random() * 1.8]);

    const resize = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = width * ratio;
      canvas.height = height * ratio;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    };
    const dot = (x: number, y: number, r: number, color: string, alpha: number) => {
      ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, 6.29);
      ctx.fill();
    };
    const burst = (x: number, y: number, color: string) => {
      if (sparks.length > 2800) return;
      for (let i = 0; i < 110; i++) {
        const a = Math.random() * 6.29, v = 40 + Math.random() * 180;
        sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1 + Math.random(), color: i % 4 ? color : "#FFF4DC" });
      }
    };
    const launch = (x: number, end: number) => {
      const palette = theme === "new-year"
        ? ["#F2C66D", "#FFF4DC", "#5B8CFF", "#FFFFFF", "#18CDC4"]
        : COLORS;
      if (rockets.length < 12) rockets.push({ x, y: height, end, color: palette[Math.floor(Math.random() * palette.length)] });
    };
    const celebrate = () => {
      for (let i = 0; i < 10; i++) {
        timers.push(window.setTimeout(() => launch(width * (0.1 + Math.random() * 0.8), height * (0.1 + Math.random() * 0.35)), i * 240));
      }
    };
    // Les étincelles se rassemblent pour former un mot.
    const write = (text: string, persist = true) => {
      if (!width || !height) return;
      if (persist && text.trim()) {
        const expiresAt = celebrationEndsAt || Date.now() + 30 * 60_000;
        saveWish(text.trim(), year, expiresAt);
        savedWishes.push({ text: text.trim(), year, expiresAt });
      }
      const off = document.createElement("canvas");
      off.width = width;
      off.height = height;
      const c = off.getContext("2d", { willReadFrequently: true })!;
      let size = Math.min(width * 0.24, 200);
      c.font = `900 ${size}px Gilroy, sans-serif`;
      size *= Math.min(1, (width * 0.9) / c.measureText(text).width);
      c.font = `900 ${size}px Gilroy, sans-serif`;
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillText(text, width / 2, height * 0.22);
      const data = c.getImageData(0, 0, off.width, off.height).data;
      const gap = Math.max(4, Math.round(size / 24));
      sparks.length = 0;
      for (let y = 0; y < off.height; y += gap) {
        for (let x = 0; x < off.width; x += gap) {
          if (data[(y * off.width + x) * 4 + 3] > 128) {
            sparks.push({ x: width / 2, y: height, tx: x, ty: y, vx: (Math.random() - 0.5) * 80, vy: -Math.random() * 40, life: 6, color: x < width / 2 ? "#F2C66D" : "#18CDC4" });
          }
        }
      }
      celebrate();
    };

    const draw = (time: number) => {
      const dt = Math.min((time - last) / 1000, 0.04);
      last = time;
      ctx.clearRect(0, 0, width, height);
      // Guirlande fine au bord haut : elle ne couvre pas la navigation.
      const bulbs = Math.floor(width / 40);
      for (let i = 0; i < bulbs; i++) {
        const x = ((i + 0.5) / bulbs) * width;
        const y = 3 + Math.abs(Math.sin((x / width) * Math.PI * 5)) * 9;
        const glow = 0.55 + 0.45 * Math.sin(time / 600 + i * 1.7);
        dot(x, y, 8, COLORS[i % 5], glow * 0.18);
        dot(x, y, 2.6, COLORS[i % 5], 0.45 + glow * 0.5);
      }
      for (const [mx, my, r] of motes) {
        const drift = (my + time * r * (theme === "christmas" ? 0.000012 : -0.000016)) % 1;
        dot(mx * width + Math.sin(time / 1500 + my * 9) * 12, ((drift + 1) % 1) * height, r, "#E5AE45", 0.55);
      }
      for (let i = rockets.length - 1; i >= 0; i--) {
        const r = rockets[i];
        r.y -= dt * Math.max(280, (r.y - r.end) * 2.4);
        dot(r.x, r.y, 2.4, r.color, 1);
        dot(r.x, r.y + 14, 1.5, r.color, 0.4);
        if (r.y <= r.end + 3) { burst(r.x, r.y, r.color); rockets.splice(i, 1); }
      }
      for (let i = sparks.length - 1; i >= 0; i--) {
        const p = sparks[i];
        p.life -= dt;
        if (p.tx !== undefined && p.life > 1) {
          p.x += (p.tx - p.x) * Math.min(1, dt * 3.5);
          p.y += (p.ty! - p.y) * Math.min(1, dt * 3.5);
        } else {
          p.vx *= 0.975;
          p.vy = p.vy * 0.975 + 70 * dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
        }
        if (p.life <= 0) sparks.splice(i, 1);
        else dot(p.x, p.y, 1.8, p.color, p.life);
      }
      // Les vœux préparés avant minuit apparaissent ensemble dès le lancement.
      if (zero) {
        ctx.textAlign = "center";
        ctx.font = "700 18px Gilroy, sans-serif";
        savedWishes
          .filter((wish) => wish.expiresAt > Date.now())
          .forEach((wish, index) => {
            ctx.globalAlpha = 0.82;
            ctx.fillStyle = index % 2 ? "#18CDC4" : "#F2C66D";
            ctx.fillText(`✦ ${wish.text}`, width / 2, height * 0.72 + (index % 8) * 28);
          });
        ctx.globalAlpha = 1;
      }
      frame = requestAnimationFrame(draw);
    };

    const onClick = (e: MouseEvent) => {
      const el = e.target as Element;
      if (el.closest("a,button,input,select,textarea,label,[role=button]") || (!modal && el.closest("dialog"))) return;
      if (window.getSelection()?.toString()) return;
      const box = canvas.getBoundingClientRect();
      launch(e.clientX - box.left, e.clientY - box.top);
    };

    const sizes = new ResizeObserver(resize);
    sizes.observe(canvas);
    resize();
    host.addEventListener("click", onClick);
    if (zero) {
      celebrate();
      intervals.push(window.setInterval(celebrate, 4200));
    }
    frame = requestAnimationFrame(draw); // suspendu par le navigateur si l’onglet est masqué
    api.current = { celebrate, write };
    return () => {
      cancelAnimationFrame(frame);
      timers.forEach(window.clearTimeout);
      intervals.forEach(window.clearInterval);
      sizes.disconnect();
      host.removeEventListener("click", onClick);
      api.current = null;
    };
  }, [theme, animate, modal, api, zero, year, celebrationEndsAt]);

  // À minuit, l’année s’écrit dans le ciel (une fois par visite hors scène).
  useEffect(() => {
    const key = `afroza-finale-${year}`;
    let seen = false;
    try { seen = sessionStorage.getItem(key) === "1"; } catch {}
    if (!zero || (seen && !modal)) return;
    const timer = window.setTimeout(() => {
      api.current?.write(String(year), false);
      try { sessionStorage.setItem(key, "1"); } catch {}
    }, 300);
    return () => window.clearTimeout(timer);
  }, [zero, year, modal, api]);

  return <canvas ref={ref} className="seasonal-sky" aria-hidden="true" />;
}

/* ---------- Le grand décompte du hero ---------- */

/** À placer dans le hero (conteneur `relative`). Répétition : ?theme=new-year&countdown=15 */
export function SeasonalHeroMoment() {
  const { active, remaining, label, units } = useFete();
  const ref = useRef<HTMLElement>(null);

  // Quand ce bloc est à l’écran, la barre flottante s’efface pour éviter le doublon.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new IntersectionObserver(([e]) => { el.dataset.visible = String(e.isIntersecting); }, { threshold: 0.6 });
    observer.observe(el);
    return () => observer.disconnect();
  }, [active]);

  if (!active) return null;
  return (
    <aside ref={ref} className="seasonal-hero" aria-label="Décompte des fêtes">
      <p className="seasonal-title">{label}</p>
      {remaining > 0 && <Digits units={units} />}
      <button type="button" className="seasonal-button seasonal-button--main" onClick={() => window.dispatchEvent(new Event(OPEN_EVENT))}>
        {remaining > 0 ? "Vivre le passage et écrire un vœu" : "Écrire un vœu dans le ciel"}
      </button>
    </aside>
  );
}
