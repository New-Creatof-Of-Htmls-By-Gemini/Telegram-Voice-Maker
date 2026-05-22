import * as path from "path";
import * as fs from "fs";
import { logger } from "./logger";
import sharp from "sharp";

const ASSETS_DIR = path.join(__dirname, "..", "assets");

interface ImageConfig {
  src: string;
  dst: string;
  title: string;
  subtitle: string;
  note: string;
  titleColor: string;
}

const CONFIGS: ImageConfig[] = [
  {
    src: "welcome.png",
    dst: "welcome_final.png",
    title: "Welcome to",
    subtitle: "RHVoice TTS Bot",
    note: "Text to Speech \u2022 9 Voices",
    titleColor: "#ffffff",
  },
  {
    src: "make_tts.png",
    dst: "make_tts_final.png",
    title: "Make TTS",
    subtitle: "Choose your voice",
    note: "English \u0026 Russian",
    titleColor: "#fb923c",
  },
  {
    src: "settings.png",
    dst: "settings_final.png",
    title: "Settings",
    subtitle: "Manage your account",
    note: "Premium \u0026 Preferences",
    titleColor: "#93c5fd",
  },
];

function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildSvg(w: number, h: number, cfg: ImageConfig): Buffer {
  const top = Math.floor(h * 0.56);
  const rest = h - top;
  const y1 = top + Math.floor(rest * 0.26);
  const y2 = top + Math.floor(rest * 0.54);
  const y3 = top + Math.floor(rest * 0.80);
  const fs1 = Math.floor(w * 0.070);
  const fs2 = Math.floor(w * 0.056);
  const fs3 = Math.floor(w * 0.033);
  const cx = Math.floor(w / 2);

  const svg = `<svg width="${w}" height="${h}" xmlns="http://www.w3.org/2000/svg">
    <rect x="0" y="${top}" width="${w}" height="${rest}" fill="rgba(0,0,0,0.74)" />
    <text x="${cx}" y="${y1}" font-family="DejaVu Sans Bold,DejaVu Sans,Arial,sans-serif" font-size="${fs1}" font-weight="bold" fill="${cfg.titleColor}" text-anchor="middle">${escapeXml(cfg.title)}</text>
    <text x="${cx}" y="${y2}" font-family="DejaVu Sans Bold,DejaVu Sans,Arial,sans-serif" font-size="${fs2}" font-weight="bold" fill="#c4b5fd" text-anchor="middle">${escapeXml(cfg.subtitle)}</text>
    <text x="${cx}" y="${y3}" font-family="DejaVu Sans,Arial,sans-serif" font-size="${fs3}" fill="#94a3b8" text-anchor="middle">${escapeXml(cfg.note)}</text>
  </svg>`;
  return Buffer.from(svg);
}

export async function prepareImages(): Promise<void> {
  if (!fs.existsSync(ASSETS_DIR)) {
    logger.warn({ ASSETS_DIR }, "Assets directory not found");
    return;
  }

  for (const cfg of CONFIGS) {
    const src = path.join(ASSETS_DIR, cfg.src);
    const dst = path.join(ASSETS_DIR, cfg.dst);

    if (!fs.existsSync(src)) {
      logger.warn({ src }, "Source image missing, skipping overlay");
      continue;
    }

    try {
      const img = sharp(src);
      const meta = await img.metadata();
      const w = meta.width ?? 1024;
      const h = meta.height ?? 1024;
      const overlay = buildSvg(w, h, cfg);
      await img.composite([{ input: overlay, blend: "over" }]).png().toFile(dst);
      logger.info({ dst }, "Image composited with text overlay");
    } catch (err) {
      logger.error({ err, src }, "Failed to composite image");
    }
  }
}

export function getImagePath(name: "welcome" | "make_tts" | "settings"): string {
  const finalPath = path.join(ASSETS_DIR, `${name}_final.png`);
  const srcPath = path.join(ASSETS_DIR, `${name}.png`);
  if (fs.existsSync(finalPath)) return finalPath;
  if (fs.existsSync(srcPath)) return srcPath;
  return "";
}
