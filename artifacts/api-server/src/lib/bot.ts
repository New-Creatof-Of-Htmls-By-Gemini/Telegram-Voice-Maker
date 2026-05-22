import TelegramBot from "node-telegram-bot-api";
import * as fs from "fs";
import { VOICES, VOICE_MAP } from "./voices";
import { synthesize } from "./tts";
import {
  isPremium,
  canGenerate,
  incrementCount,
  getRemainingToday,
  activatePremium,
  redeemCode,
  FREE_DAILY_LIMIT,
} from "./premium";
import { getImagePath } from "./imagePrep";
import { logger } from "./logger";

type Step = "idle" | "await_tts" | "await_code";

interface ChatState {
  step: Step;
  voice?: string;
  speed: number;   // -1.0 .. 1.0
  pitch: number;   // -1.0 .. 1.0
  lastMsgId?: number;  // last bot message to delete on navigate
}

const chatStates = new Map<number, ChatState>();

function getState(id: number): ChatState {
  return chatStates.get(id) ?? { step: "idle", speed: 0, pitch: 0 };
}
function setState(id: number, s: ChatState): void {
  chatStates.set(id, s);
}

/* ── helpers ── */

async function tryDelete(
  bot: TelegramBot,
  chatId: number,
  msgId?: number,
): Promise<void> {
  if (!msgId) return;
  try {
    await bot.deleteMessage(chatId, msgId);
  } catch {}
}

function speedLabel(v: number): string {
  if (v <= -0.4) return "🐢 Slow";
  if (v >= 0.4)  return "🚀 Fast";
  return "▶️ Normal";
}
function pitchLabel(v: number): string {
  if (v <= -0.4) return "📉 Low";
  if (v >= 0.4)  return "📈 High";
  return "🎵 Normal";
}

function voiceSelectKeyboard(
  voiceId: string,
  speed: number,
  pitch: number,
): TelegramBot.InlineKeyboardButton[][] {
  const isSpeedSlow   = speed <= -0.4;
  const isSpeedNormal = speed > -0.4 && speed < 0.4;
  const isSpeedFast   = speed >= 0.4;
  const isPitchLow    = pitch <= -0.4;
  const isPitchNormal = pitch > -0.4 && pitch < 0.4;
  const isPitchHigh   = pitch >= 0.4;

  return [
    [
      { text: `⚡ Speed: ${speedLabel(speed)}`, callback_data: "noop" },
    ],
    [
      { text: isSpeedSlow   ? "✅ 🐢 Slow"   : "🐢 Slow",   callback_data: `speed_slow_${voiceId}` },
      { text: isSpeedNormal ? "✅ ▶️ Normal" : "▶️ Normal", callback_data: `speed_norm_${voiceId}` },
      { text: isSpeedFast   ? "✅ 🚀 Fast"   : "🚀 Fast",   callback_data: `speed_fast_${voiceId}` },
    ],
    [
      { text: `🎵 Pitch: ${pitchLabel(pitch)}`, callback_data: "noop" },
    ],
    [
      { text: isPitchLow    ? "✅ 📉 Low"    : "📉 Low",    callback_data: `pitch_low_${voiceId}` },
      { text: isPitchNormal ? "✅ 🎵 Normal" : "🎵 Normal", callback_data: `pitch_norm_${voiceId}` },
      { text: isPitchHigh   ? "✅ 📈 High"   : "📈 High",   callback_data: `pitch_high_${voiceId}` },
    ],
    [
      { text: "🔊 Sample", callback_data: `sample_${voiceId}` },
      { text: "▶️ Start TTS", callback_data: `start_tts_${voiceId}` },
    ],
    [
      { text: "🔙 Back", callback_data: "make_tts" },
    ],
  ];
}

function voicePickerKeyboard(): TelegramBot.InlineKeyboardButton[][] {
  const en = VOICES.filter((v) => v.lang === "en");
  const ru = VOICES.filter((v) => v.lang === "ru");
  const rows: TelegramBot.InlineKeyboardButton[][] = [];

  rows.push([{ text: "─── 🇬🇧 English ───", callback_data: "noop" }]);
  for (let i = 0; i < en.length; i += 2) {
    const row: TelegramBot.InlineKeyboardButton[] = [
      { text: en[i]!.display, callback_data: `voice_${en[i]!.id}` },
    ];
    if (en[i + 1])
      row.push({ text: en[i + 1]!.display, callback_data: `voice_${en[i + 1]!.id}` });
    rows.push(row);
  }

  rows.push([{ text: "─── 🇷🇺 Russian ───", callback_data: "noop" }]);
  for (let i = 0; i < ru.length; i += 2) {
    const row: TelegramBot.InlineKeyboardButton[] = [
      { text: ru[i]!.display, callback_data: `voice_${ru[i]!.id}` },
    ];
    if (ru[i + 1])
      row.push({ text: ru[i + 1]!.display, callback_data: `voice_${ru[i + 1]!.id}` });
    rows.push(row);
  }

  rows.push([{ text: "🔙 Back", callback_data: "back_to_start" }]);
  return rows;
}

const HOME_KB: TelegramBot.InlineKeyboardMarkup = {
  inline_keyboard: [
    [
      { text: "🎙 Make TTS", callback_data: "make_tts" },
      { text: "⚙️ Settings", callback_data: "settings" },
    ],
  ],
};

/* ── screen senders — each returns the sent message_id ── */

async function sendWelcome(
  bot: TelegramBot,
  chatId: number,
  prevMsgId?: number,
): Promise<void> {
  await tryDelete(bot, chatId, prevMsgId);
  const imgPath = getImagePath("welcome");
  const caption =
    "👋 *Welcome to AMVoice Bot\\!*\n\n" +
    "Convert text to natural\\-sounding speech\\.\n\n" +
    "🎙 *9 voices* — English & Russian\n" +
    "⭐ *Premium* — unlimited TTS \\(20 Stars\\)\n\n" +
    "Choose an option below:";
  let sent: TelegramBot.Message;
  if (imgPath) {
    sent = await bot.sendPhoto(chatId, imgPath, {
      caption,
      parse_mode: "MarkdownV2",
      reply_markup: HOME_KB,
    });
  } else {
    sent = await bot.sendMessage(chatId, caption, {
      parse_mode: "MarkdownV2",
      reply_markup: HOME_KB,
    });
  }
  const s = getState(chatId);
  setState(chatId, { ...s, step: "idle", lastMsgId: sent.message_id });
}

async function sendVoicePicker(
  bot: TelegramBot,
  chatId: number,
  prevMsgId?: number,
): Promise<void> {
  await tryDelete(bot, chatId, prevMsgId);
  const imgPath = getImagePath("make_tts");
  const caption = "🎙 *Select a voice:*";
  const kb = { inline_keyboard: voicePickerKeyboard() };
  let sent: TelegramBot.Message;
  if (imgPath) {
    sent = await bot.sendPhoto(chatId, imgPath, {
      caption,
      parse_mode: "Markdown",
      reply_markup: kb,
    });
  } else {
    sent = await bot.sendMessage(chatId, caption, {
      parse_mode: "Markdown",
      reply_markup: kb,
    });
  }
  const s = getState(chatId);
  setState(chatId, { ...s, step: "idle", lastMsgId: sent.message_id });
}

async function sendVoiceSettings(
  bot: TelegramBot,
  chatId: number,
  voiceId: string,
  userId: number,
  prevMsgId?: number,
): Promise<void> {
  await tryDelete(bot, chatId, prevMsgId);
  const voice = VOICE_MAP.get(voiceId);
  if (!voice) return;
  const s = getState(chatId);
  const { speed, pitch } = s;
  const premium = isPremium(userId);
  const remaining = getRemainingToday(userId);
  const statusLine = premium
    ? "_✨ Premium — unlimited TTS_"
    : `_📊 Free — ${remaining === Infinity ? "∞" : remaining} left today_`;
  const langLabel = voice.lang === "en" ? "🇬🇧 English" : "🇷🇺 Russian";
  const genderLabel = voice.gender === "M" ? "👨 Male" : "👩 Female";

  const sent = await bot.sendMessage(
    chatId,
    `*${voice.display}*  ·  ${langLabel}  ·  ${genderLabel}\n\n${statusLine}\n\nAdjust speed & pitch, then tap *Start TTS*:`,
    {
      parse_mode: "Markdown",
      reply_markup: { inline_keyboard: voiceSelectKeyboard(voiceId, speed, pitch) },
    },
  );
  setState(chatId, { ...s, voice: voiceId, step: "idle", lastMsgId: sent.message_id });
}

/* ── bot factory ── */

export function startBot(): TelegramBot {
  const TOKEN = process.env.TELEGRAM_BOT_TOKEN;
  if (!TOKEN) throw new Error("TELEGRAM_BOT_TOKEN not set");

  const bot = new TelegramBot(TOKEN, { polling: true });
  logger.info("Telegram bot started (polling)");

  /* /start */
  bot.onText(/\/start/, async (msg) => {
    const chatId = msg.chat.id;
    const { lastMsgId } = getState(chatId);
    setState(chatId, { step: "idle", speed: 0, pitch: 0 });
    try {
      await sendWelcome(bot, chatId, lastMsgId);
    } catch (err) {
      logger.error({ err }, "/start error");
    }
  });

  /* Callback queries */
  bot.on("callback_query", async (query) => {
    const chatId = query.message?.chat.id;
    if (!chatId) return;
    const userId = query.from.id;
    const data = query.data ?? "";
    const s = getState(chatId);

    try { await bot.answerCallbackQuery(query.id); } catch {}

    if (data === "noop") return;

    /* ── back to start ── */
    if (data === "back_to_start") {
      setState(chatId, { step: "idle", speed: s.speed, pitch: s.pitch });
      await sendWelcome(bot, chatId, s.lastMsgId);
      return;
    }

    /* ── make tts (voice picker) ── */
    if (data === "make_tts") {
      await sendVoicePicker(bot, chatId, s.lastMsgId);
      return;
    }

    /* ── voice selected ── */
    if (data.startsWith("voice_")) {
      const voiceId = data.slice(6);
      if (!VOICE_MAP.has(voiceId)) return;
      await sendVoiceSettings(bot, chatId, voiceId, userId, s.lastMsgId);
      return;
    }

    /* ── speed controls ── */
    if (data.startsWith("speed_")) {
      const parts = data.split("_");
      const level = parts[1]!;         // slow / norm / fast
      const voiceId = parts.slice(2).join("_");
      const newSpeed = level === "slow" ? -0.5 : level === "fast" ? 0.5 : 0;
      setState(chatId, { ...s, speed: newSpeed, voice: voiceId });
      await sendVoiceSettings(bot, chatId, voiceId, userId, s.lastMsgId);
      return;
    }

    /* ── pitch controls ── */
    if (data.startsWith("pitch_")) {
      const parts = data.split("_");
      const level = parts[1]!;         // low / norm / high
      const voiceId = parts.slice(2).join("_");
      const newPitch = level === "low" ? -0.5 : level === "high" ? 0.5 : 0;
      setState(chatId, { ...s, pitch: newPitch, voice: voiceId });
      await sendVoiceSettings(bot, chatId, voiceId, userId, s.lastMsgId);
      return;
    }

    /* ── voice sample ── */
    if (data.startsWith("sample_")) {
      const voiceId = data.slice(7);
      const voice = VOICE_MAP.get(voiceId);
      if (!voice) return;
      const sampleText = voice.lang === "en"
        ? `Hello! This is a voice sample. My name is ${voice.id.charAt(0).toUpperCase() + voice.id.slice(1)}. Welcome to AMVoice Bot!`
        : `Привет! Это пример голоса. Добро пожаловать в AMVoice Bot!`;

      const genMsg = await bot.sendMessage(
        chatId,
        `⏳ *Generating sample…*\n🎙 *${voice.display}*`,
        { parse_mode: "Markdown" },
      );
      try {
        const wavBuffer = await synthesize(sampleText, voiceId, {
          speed: s.speed,
          pitch: s.pitch,
        });
        try { await bot.deleteMessage(chatId, genMsg.message_id); } catch {}
        await bot.sendVoice(chatId, wavBuffer, {
          caption: `🔊 Sample — *${voice.display}*`,
          parse_mode: "Markdown",
          reply_markup: {
            inline_keyboard: [
              [
                { text: "▶️ Start TTS", callback_data: `start_tts_${voiceId}` },
                { text: "🔙 Back", callback_data: `voice_${voiceId}` },
              ],
            ],
          },
        });
      } catch (err) {
        logger.error({ err }, "Sample synthesis error");
        const errMsg = err instanceof Error ? err.message : String(err);
        try {
          await bot.editMessageText(`❌ Sample failed: ${errMsg}`, {
            chat_id: chatId,
            message_id: genMsg.message_id,
          });
        } catch {}
      }
      return;
    }

    /* ── start TTS flow ── */
    if (data.startsWith("start_tts_")) {
      const voiceId = data.slice(10);
      await tryDelete(bot, chatId, s.lastMsgId);
      setState(chatId, { ...s, step: "await_tts", voice: voiceId, lastMsgId: undefined });
      const sent = await bot.sendMessage(
        chatId,
        "✏️ *Send me the text to convert to speech:*",
        {
          parse_mode: "Markdown",
          reply_markup: {
            inline_keyboard: [
              [{ text: "❌ Cancel", callback_data: "back_to_start" }],
            ],
          },
        },
      );
      setState(chatId, { ...s, step: "await_tts", voice: voiceId, lastMsgId: sent.message_id });
      return;
    }

    /* ── try again ── */
    if (data === "try_again_tts") {
      const voiceId = s.voice;
      if (!voiceId) {
        await sendVoicePicker(bot, chatId, s.lastMsgId);
        return;
      }
      await tryDelete(bot, chatId, s.lastMsgId);
      setState(chatId, { ...s, step: "await_tts", lastMsgId: undefined });
      const sent = await bot.sendMessage(
        chatId,
        "✏️ *Send me the text to convert:*",
        {
          parse_mode: "Markdown",
          reply_markup: {
            inline_keyboard: [
              [{ text: "❌ Cancel", callback_data: "back_to_start" }],
            ],
          },
        },
      );
      setState(chatId, { ...s, step: "await_tts", lastMsgId: sent.message_id });
      return;
    }

    /* ── settings ── */
    if (data === "settings") {
      const premium = isPremium(userId);
      const imgPath = getImagePath("settings");
      const remaining = getRemainingToday(userId);
      const caption = premium
        ? "⚙️ *Settings*\n\n✨ Status: *Premium* — unlimited TTS!"
        : `⚙️ *Settings*\n\n📊 Status: *Free* — ${remaining}/${FREE_DAILY_LIMIT} left today\n\n🌟 Upgrade to *Premium* for unlimited TTS!`;
      const kb: TelegramBot.InlineKeyboardButton[][] = premium
        ? [[{ text: "🔙 Back", callback_data: "back_to_start" }]]
        : [
            [{ text: "⭐ Buy Premium — 20 Stars", callback_data: "buy_premium" }],
            [{ text: "🔑 Redeem Code", callback_data: "enter_code" }],
            [{ text: "🔙 Back", callback_data: "back_to_start" }],
          ];

      await tryDelete(bot, chatId, s.lastMsgId);
      let sent: TelegramBot.Message;
      if (imgPath) {
        sent = await bot.sendPhoto(chatId, imgPath, {
          caption,
          parse_mode: "Markdown",
          reply_markup: { inline_keyboard: kb },
        });
      } else {
        sent = await bot.sendMessage(chatId, caption, {
          parse_mode: "Markdown",
          reply_markup: { inline_keyboard: kb },
        });
      }
      setState(chatId, { ...s, step: "idle", lastMsgId: sent.message_id });
      return;
    }

    /* ── buy premium ── */
    if (data === "buy_premium") {
      try {
        await bot.sendInvoice(
          chatId,
          "AMVoice Premium (BLACK FRIDAY!)",
          "Unlimited text-to-speech with all 9 voices. No daily limits!",
          "rhvoice_premium (BLACK FRIDAY!)",
          "",
          "XTR",
          [{ label: "Premium (Lifetime)", amount: 10 }],
        );
      } catch (err) {
        logger.error({ err }, "sendInvoice error");
        await bot.sendMessage(chatId, "❌ Could not create invoice. Please try again.");
      }
      return;
    }

    /* ── enter code ── */
    if (data === "enter_code") {
      await tryDelete(bot, chatId, s.lastMsgId);
      setState(chatId, { ...s, step: "await_code", lastMsgId: undefined });
      const sent = await bot.sendMessage(chatId, "🔑 *Enter your premium code:*", {
        parse_mode: "Markdown",
        reply_markup: {
          inline_keyboard: [
            [{ text: "❌ Cancel", callback_data: "back_to_start" }],
          ],
        },
      });
      setState(chatId, { ...s, step: "await_code", lastMsgId: sent.message_id });
      return;
    }
  });

  /* Text messages */
  bot.on("message", async (msg) => {
    if (!msg.text || msg.text.startsWith("/")) return;
    const chatId = msg.chat.id;
    const userId = msg.from!.id;
    const s = getState(chatId);

    /* ── code redemption ── */
    if (s.step === "await_code") {
      await tryDelete(bot, chatId, s.lastMsgId);
      setState(chatId, { ...s, step: "idle", lastMsgId: undefined });
      const code = msg.text.trim();
      const result = redeemCode(userId, code);
      const sent = await bot.sendMessage(
        chatId,
        result.ok ? `✅ ${result.msg}` : `❌ ${result.msg}`,
        {
          parse_mode: "Markdown",
          reply_markup: {
            inline_keyboard: [
              [{ text: "🏠 Back to Start", callback_data: "back_to_start" }],
            ],
          },
        },
      );
      setState(chatId, { ...s, step: "idle", lastMsgId: sent.message_id });
      return;
    }

    /* ── TTS generation ── */
    if (s.step === "await_tts") {
      const voiceId = s.voice;
      if (!voiceId) {
        setState(chatId, { ...s, step: "idle" });
        await bot.sendMessage(chatId, "⚠️ No voice selected. Please start over.");
        return;
      }

      if (!canGenerate(userId)) {
        const sent = await bot.sendMessage(
          chatId,
          `⚠️ *Daily limit reached!*\n\nFree users get ${FREE_DAILY_LIMIT} TTS per day.\nUpgrade to Premium for unlimited access!`,
          {
            parse_mode: "Markdown",
            reply_markup: {
              inline_keyboard: [
                [{ text: "⭐ Buy Premium — 10 Stars (BLACK FRIDAY!)", callback_data: "buy_premium" }],
                [{ text: "🔑 Redeem Code", callback_data: "enter_code" }],
                [{ text: "🏠 Back", callback_data: "back_to_start" }],
              ],
            },
          },
        );
        setState(chatId, { ...s, lastMsgId: sent.message_id });
        return;
      }

      const text = msg.text.trim();
      if (text.length > 1000) {
        await bot.sendMessage(chatId, "⚠️ Text too long (max 1000 chars). Please shorten it.");
        return;
      }

      /* ── show generating indicator ── */
      await tryDelete(bot, chatId, s.lastMsgId);
      setState(chatId, { ...s, step: "idle", lastMsgId: undefined });

      const voice = VOICE_MAP.get(voiceId)!;
      const genMsg = await bot.sendMessage(
        chatId,
        `⏳ *Generating audio…*\n\n🎙 Voice: *${voice.display}*\n⚡ Speed: ${speedLabel(s.speed)}  🎵 Pitch: ${pitchLabel(s.pitch)}`,
        { parse_mode: "Markdown" },
      );

      try {
        const wavBuffer = await synthesize(text, voiceId, {
          speed: s.speed,
          pitch: s.pitch,
        });
        incrementCount(userId);
        const premium = isPremium(userId);
        const remaining = getRemainingToday(userId);
        const caption = premium
          ? `🎙 *${voice.display}* · ✨ Premium`
          : `🎙 *${voice.display}* · ${remaining} free TTS left today`;

        /* delete the "Generating…" message before sending voice */
        try { await bot.deleteMessage(chatId, genMsg.message_id); } catch {}

        const sent = await bot.sendVoice(chatId, wavBuffer, {
          caption,
          parse_mode: "Markdown",
          reply_markup: {
            inline_keyboard: [
              [
                { text: "🔄 Again", callback_data: "try_again_tts" },
                { text: "🎙 New Voice", callback_data: "make_tts" },
              ],
              [{ text: "🏠 Home", callback_data: "back_to_start" }],
            ],
          },
        });
        setState(chatId, { ...s, step: "idle", voice: voiceId, lastMsgId: sent.message_id });
      } catch (err) {
        logger.error({ err }, "TTS error");
        const errMsg = err instanceof Error ? err.message : String(err);
        try {
          await bot.editMessageText(
            `❌ *TTS failed*\n\`${errMsg}\`\n\nTry a different voice or text.`,
            { chat_id: chatId, message_id: genMsg.message_id, parse_mode: "Markdown" },
          );
        } catch {
          await bot.sendMessage(chatId, `❌ TTS failed: ${errMsg}`);
        }
        setState(chatId, { ...s, step: "await_tts", voice: voiceId, lastMsgId: genMsg.message_id });
      }
      return;
    }
  });

  /* Payments */
  bot.on("pre_checkout_query", async (query) => {
    try { await bot.answerPreCheckoutQuery(query.id, true); } catch {}
  });

  bot.on("successful_payment", async (msg) => {
    if (!msg.from) return;
    const chatId = msg.chat.id;
    const userId = msg.from.id;
    activatePremium(userId, "infinite");
    logger.info({ userId }, "Premium activated via Telegram Stars");
    const s = getState(chatId);
    const sent = await bot.sendMessage(
      chatId,
      "✅ *Payment received\\! AMVoice Premium activated\\!*\n\n✨ You now have *unlimited TTS* for life\\.\n\nEnjoy all 9 voices with no restrictions\\!",
      {
        parse_mode: "MarkdownV2",
        reply_markup: {
          inline_keyboard: [[{ text: "🎙 Make TTS", callback_data: "make_tts" }]],
        },
      },
    );
    setState(chatId, { ...s, step: "idle", lastMsgId: sent.message_id });
  });

  bot.on("polling_error", (err) => {
    logger.error({ err }, "Polling error");
  });

  return bot;
}
