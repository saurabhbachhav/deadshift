"use client";

import Link from "next/link";
import { type CSSProperties, type PointerEvent, type ReactNode, useState } from "react";
import { DeadshiftArt, GhatArt } from "./art";
import "./store.css";

interface Game {
  slug: string;
  href: string;
  title: string;
  kicker: string;
  tagline: string;
  blurb: string;
  tags: string[];
  accent: string;
  Art: (props: { label?: string }) => ReactNode;
  artLabel: string;
  badge?: string;
}

const GAMES: Game[] = [
  {
    slug: "ghat",
    href: "/bus",
    title: "Ghat Express",
    kicker: "Open-world monsoon drive",
    tagline: "Drive the red state bus through the Western Ghats in the monsoon.",
    blurb: "Climb winding hairpin ghat roads past waterfalls, misty ridges and tin-roofed villages. Stop for chai, run optional bus routes, watch your fuel and go wherever the road takes you.",
    tags: ["Solo · Open world", "Driving sim", "Western Ghats", "Monsoon"],
    accent: "#f5b223",
    Art: GhatArt,
    artLabel: "A red and yellow state bus climbing hairpin roads on green monsoon hills, with a waterfall on a black basalt cliff and mist drifting over the ridges.",
    badge: "New",
  },
  {
    slug: "deadshift",
    href: "/deadshift",
    title: "Deadshift",
    kicker: "Co-op office horror",
    tagline: "Ten minutes. Every floor. Get out together.",
    blurb: "The office has turned. Team up with colleagues, grab the access tokens, restore power and escape before the shift ends.",
    tags: ["Co-op · 1–6 players", "FPS", "Zombies", "Online rooms"],
    accent: "#ff3b2f",
    Art: DeadshiftArt,
    artLabel: "A dark office corridor lit by a red alarm, with a zombie silhouette in front of a lift door.",
  },
];

const tilt = (e: PointerEvent<HTMLElement>) => {
  if (e.pointerType !== "mouse") return;
  const el = e.currentTarget;
  const r = el.getBoundingClientRect();
  el.style.setProperty("--rx", `${((e.clientY - r.top) / r.height - 0.5) * -6}deg`);
  el.style.setProperty("--ry", `${((e.clientX - r.left) / r.width - 0.5) * 8}deg`);
  el.style.setProperty("--mx", `${((e.clientX - r.left) / r.width) * 100}%`);
  el.style.setProperty("--my", `${((e.clientY - r.top) / r.height) * 100}%`);
};
const untilt = (e: PointerEvent<HTMLElement>) => {
  e.currentTarget.style.setProperty("--rx", "0deg");
  e.currentTarget.style.setProperty("--ry", "0deg");
  e.currentTarget.style.setProperty("--mx", "50%");
  e.currentTarget.style.setProperty("--my", "50%");
};

function PlayIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z" fill="currentColor" />
    </svg>
  );
}

function Tags({ tags }: { tags: string[] }) {
  return (
    <ul className="gs-tags" aria-label="Tags">
      {tags.map((t) => <li key={t}>{t}</li>)}
    </ul>
  );
}

function Hero({ game }: { game: Game }) {
  const { Art } = game;
  return (
    <section className="gs-hero" aria-labelledby="gs-hero-title" style={{ "--accent": game.accent } as CSSProperties}>
      <div className="gs-hero-art"><Art label={game.artLabel} /></div>
      <div className="gs-hero-shade" aria-hidden="true" />
      <div className="gs-hero-copy">
        <p className="gs-kicker">{game.badge && <span className="gs-badge">{game.badge}</span>} Featured · {game.kicker}</p>
        <h1 id="gs-hero-title">{game.title}</h1>
        <p className="gs-hero-tagline">{game.tagline}</p>
        <p className="gs-hero-blurb">{game.blurb}</p>
        <Tags tags={game.tags} />
        <div className="gs-hero-actions">
          <Link className="gs-play gs-play--big" href={game.href} aria-label={`Play ${game.title} now`}><PlayIcon /> Play now</Link>
          <a className="gs-ghost" href="#gs-library-title">Browse games</a>
        </div>
        <p className="gs-free">Free · Runs in your browser · Keyboard and mouse</p>
      </div>
    </section>
  );
}

function Card({ game, index }: { game: Game; index: number }) {
  const { Art } = game;
  return (
    <li className="gs-card-wrap" style={{ "--i": index, "--accent": game.accent } as CSSProperties}>
      <Link href={game.href} className="gs-card" onPointerMove={tilt} onPointerLeave={untilt}
        aria-label={`Play ${game.title} — ${game.tags.join(", ")}`}>
        <div className="gs-card-art">
          <Art />
          {game.badge && <span className="gs-badge gs-badge--corner">{game.badge}</span>}
          <span className="gs-card-glare" aria-hidden="true" />
        </div>
        <div className="gs-card-body">
          <p className="gs-kicker">{game.kicker}</p>
          <h3>{game.title}</h3>
          <p className="gs-card-tagline">{game.tagline}</p>
          <Tags tags={game.tags} />
          <span className="gs-play"><PlayIcon /> Play</span>
        </div>
      </Link>
    </li>
  );
}

const CREDITS = [
  {
    title: "Thin Zombie [ Awake Zombie Asset ]",
    source: "https://opengameart.org/content/thin-zombie-awake-zombie-asset",
    author: "Rosswet Mobile",
    authorUrl: "http://rosswet.com",
    license: "CC-BY 3.0",
    licenseUrl: "https://creativecommons.org/licenses/by/3.0/",
    note: "used in Deadshift; converted to glTF, retextured and rescaled",
  },
];

function Credits() {
  const [open, setOpen] = useState(false);
  return (
    <div className="gs-credits">
      <button type="button" className="gs-textbtn" aria-expanded={open} aria-controls="gs-credits-panel" onClick={() => setOpen((v) => !v)}>
        Credits
      </button>
      {open && (
        <section className="gs-credits-panel" id="gs-credits-panel" aria-label="Credits">
          <ul>
            {CREDITS.map((c) => (
              <li key={c.source}>
                <a href={c.source} target="_blank" rel="noopener noreferrer">“{c.title}”</a> by{" "}
                <a href={c.authorUrl} target="_blank" rel="noopener noreferrer">{c.author}</a>,{" "}
                <a href={c.licenseUrl} target="_blank" rel="noopener noreferrer">{c.license}</a>
                <small> — {c.note}.</small>
              </li>
            ))}
          </ul>
          <p>Deadshift outdoor map data and Ghat Express Baglan (Vinchure) roads, villages and nalas © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a> (ODbL); Baglan terrain from SRTM via AWS Terrain Tiles (public domain). All other models, sounds and music are CC0, MIT-licensed or original — Ghat Express is fully procedural.</p>
        </section>
      )}
    </div>
  );
}

export function Store() {
  return (
    <div className="gs-root">
      <div className="gs-aurora" aria-hidden="true" />
      <header className="gs-nav">
        <a className="gs-logo" href="/" aria-label="Game Store home">
          <svg viewBox="0 0 32 32" width="30" height="30" aria-hidden="true">
            <rect width="32" height="32" rx="8" fill="#17120f" />
            <path d="M6 22 L13 11 L17 17 L20 13 L26 22 Z" fill="#f5a623" />
          </svg>
          <span>Game Store</span>
        </a>
        <p className="gs-nav-note">{GAMES.length} games · no installs</p>
      </header>
      <main className="gs-main">
        <Hero game={GAMES[0]} />
        <section className="gs-library" aria-labelledby="gs-library-title">
          <div className="gs-section-head">
            <h2 id="gs-library-title" tabIndex={-1}>Choose your game</h2>
            <p>Pick one and you’re in — keyboard and mouse, no installs.</p>
          </div>
          <ul className="gs-grid">
            {GAMES.map((g, i) => <Card key={g.slug} game={g} index={i} />)}
            <li className="gs-card-wrap gs-soon" style={{ "--i": GAMES.length } as CSSProperties} aria-label="More games coming soon">
              <div className="gs-soon-inner">
                <span className="gs-soon-mark" aria-hidden="true">＋</span>
                <h3>More coming soon</h3>
                <p>New games land here first.</p>
              </div>
            </li>
          </ul>
        </section>
      </main>
      <footer className="gs-footer">
        <Credits />
        <span>Made for the office party · Play fair, take breaks</span>
      </footer>
    </div>
  );
}
