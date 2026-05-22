import * as fs from "fs";
import * as path from "path";
import { logger } from "./logger";

const USERS_FILE = path.join(__dirname, "..", "users.json");
const CODES_FILE = path.join(__dirname, "..", "codes.txt");

export const FREE_DAILY_LIMIT = 3;

interface UserData {
  premium: boolean;
  premiumExpiry: number;
  dailyCount: number;
  lastDate: string;
}
interface UsersStore {
  [userId: string]: UserData;
}
interface CodesStore {
  [code: string]: number;
}

function loadUsers(): UsersStore {
  try {
    return JSON.parse(fs.readFileSync(USERS_FILE, "utf8")) as UsersStore;
  } catch {
    return {};
  }
}

function saveUsers(users: UsersStore): void {
  try {
    fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2));
  } catch (err) {
    logger.error({ err }, "Failed to save users.json");
  }
}

function loadCodes(): CodesStore {
  const store: CodesStore = {};
  try {
    const lines = fs.readFileSync(CODES_FILE, "utf8").split("\n");
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const idx = trimmed.indexOf(":");
      if (idx === -1) continue;
      const code = trimmed.slice(0, idx);
      const val = trimmed.slice(idx + 1);
      store[code] = val === "infinite" ? -1 : parseInt(val, 10);
    }
  } catch {}
  return store;
}

function saveCodes(codes: CodesStore): void {
  const lines = Object.entries(codes).map(
    ([code, val]) => `${code}:${val === -1 ? "infinite" : val}`,
  );
  try {
    fs.writeFileSync(CODES_FILE, lines.join("\n") + "\n");
  } catch (err) {
    logger.error({ err }, "Failed to save codes.txt");
  }
}

function today(): string {
  return new Date().toISOString().split("T")[0] as string;
}

function getUser(userId: number): UserData {
  const users = loadUsers();
  return (
    users[String(userId)] ?? {
      premium: false,
      premiumExpiry: 0,
      dailyCount: 0,
      lastDate: "",
    }
  );
}

export function isPremium(userId: number): boolean {
  const u = getUser(userId);
  if (!u.premium) return false;
  if (u.premiumExpiry === -1) return true;
  return Date.now() / 1000 < u.premiumExpiry;
}

export function canGenerate(userId: number): boolean {
  if (isPremium(userId)) return true;
  const u = getUser(userId);
  if (u.lastDate !== today()) return true;
  return u.dailyCount < FREE_DAILY_LIMIT;
}

export function incrementCount(userId: number): void {
  const users = loadUsers();
  const key = String(userId);
  const u = users[key] ?? {
    premium: false,
    premiumExpiry: 0,
    dailyCount: 0,
    lastDate: "",
  };
  if (u.lastDate !== today()) {
    u.dailyCount = 1;
    u.lastDate = today();
  } else {
    u.dailyCount++;
  }
  users[key] = u;
  saveUsers(users);
}

export function getRemainingToday(userId: number): number {
  if (isPremium(userId)) return Infinity;
  const u = getUser(userId);
  if (u.lastDate !== today()) return FREE_DAILY_LIMIT;
  return Math.max(0, FREE_DAILY_LIMIT - u.dailyCount);
}

export function activatePremium(userId: number, days: number | "infinite"): void {
  const users = loadUsers();
  const key = String(userId);
  const u = users[key] ?? {
    premium: false,
    premiumExpiry: 0,
    dailyCount: 0,
    lastDate: "",
  };
  u.premium = true;
  u.premiumExpiry =
    days === "infinite"
      ? -1
      : Math.floor(Date.now() / 1000) + (days as number) * 86400;
  users[key] = u;
  saveUsers(users);
  logger.info({ userId, days }, "Premium activated");
}

export function redeemCode(
  userId: number,
  code: string,
): { ok: boolean; msg: string } {
  const codes = loadCodes();
  if (!(code in codes)) {
    return { ok: false, msg: "Invalid code." };
  }
  const uses = codes[code];
  if (uses === 0) {
    return { ok: false, msg: "This code has already been fully used." };
  }
  activatePremium(userId, "infinite");
  if (uses !== -1) {
    codes[code] = uses - 1;
    saveCodes(codes);
  }
  logger.info({ userId, code }, "Code redeemed");
  return { ok: true, msg: "Code accepted! You now have ✨ Infinite Premium." };
}
