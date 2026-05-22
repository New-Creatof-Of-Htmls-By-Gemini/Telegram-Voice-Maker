export interface Voice {
  id: string;
  display: string;
  lang: "en" | "ru";
  gender: "M" | "F";
}

export const VOICES: Voice[] = [
  { id: "alan",      display: "🇬🇧 Alan",      lang: "en", gender: "M" },
  { id: "bdl",       display: "🇺🇸 Bdl",       lang: "en", gender: "M" },
  { id: "clb",       display: "🇺🇸 Clb",       lang: "en", gender: "F" },
  { id: "slt",       display: "🇺🇸 Slt",       lang: "en", gender: "F" },
  { id: "anna",      display: "🇷🇺 Анна",      lang: "ru", gender: "F" },
  { id: "elena",     display: "🇷🇺 Елена",     lang: "ru", gender: "F" },
  { id: "irina",     display: "🇷🇺 Ирина",     lang: "ru", gender: "F" },
  { id: "aleksandr", display: "🇷🇺 Александр", lang: "ru", gender: "M" },
  { id: "anatol",    display: "🇷🇺 Анатол",    lang: "ru", gender: "M" },
];

export const VOICE_MAP = new Map(VOICES.map((v) => [v.id, v]));
