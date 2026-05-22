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
}

const chatStates = new Map<number, ChatState>();

function getState(id: number): ChatState {
  return chatStates.get(id) ?? { step: "idle" };
}
function setState(id: number, s: ChatState): void {
  chatStates.set(id, s);
}

function voiceKeyboard(): TelegramBot.InlineKeyboardButton[][] {
  const en = VOICES.filter((v) => v.lang === "en");
  const ru = VOICES.filter((v) => v.lang === "ru");
  const rows: TelegramBot.InlineKeyboardButton[][] = [];

  rows.push([{ text: "─── 🇬🇧 English ───", callback_data: "noop" }]);
  for (let i = 0; i < en.length; i += 2) {
    const row: TelegramBot.InlineKeyboardButton[] = [
      { text: en[i]!.display, callback_data: `voice_${en[i]!.id}` },
    ];
    if (en[i + 1])
      row.push({
        text: en[i + 1]!.display,
        callback_data: `voice_${en[i + 1]!.id}`,
      });
    rows.push(row);
  }

  rows.push([{ text: "─── 🇷🇺 Russian ───", callback_data: "noop" }]);
  for (let i = 0; i < ru.length; i += 2) {
    const row: TelegramBot.InlineKeyboardButton[] = [
      { text: ru[i]!.display, callback_data: `voice_${ru[i]!.id}` },
    ];
    if (ru[i + 1])
      row.push({
        text: ru[i + 1]!.display,
        callback_data: `voice_${ru[i + 1]!.id}`,
      });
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

async function sendWelcome(
  bot: TelegramBot,
  chatId: number,
): Promise<void> {
  const imgPath = getImagePath("welcome");
  const caption =
    "👋 *Welcome to RHVoice TTS Bot\\!*\n\n" +
    "Convert text to natural\\-sounding speech using the RHVoice engine\\.\n\n" +
    "🎙 *9 voices* — English & Russian\n" +
    "⭐ *Premium* — unlimited TTS \\(20 Stars\\)\n\n" +
    "Choose an option below:";
  if (imgPath && fs.existsSync(imgPath)) {
    await bot.sendPhoto(chatId, imgPath, {
      caption,
      parse_mode: "MarkdownV2",
      reply_markup: HOME_KB,
    });
  } else {
    await bot.sendMessage(chatId, caption, {
      parse_mode: "MarkdownV2",
      reply_markup: HOME_KB,
    });
  }
}

export function startBot(): TelegramBot {
  const TOKEN = process.env.TELEGRAM_BOT_TOKEN;
  if (!TOKEN) throw new Error("TELEGRAM_BOT_TOKEN not set");

  const bot = new TelegramBot(TOKEN, { polling: true });
  logger.info("Telegram bot started (polling)");

  // /start
  bot.onText(/\/start/, async (msg) => {
    const chatId = msg.chat.id;
    setState(chatId, { step: "idle" });
    try {
      await sendWelcome(bot, chatId);
    } catch (err) {
      logger.error({ err }, "/start error");
    }
  });

  // Callback queries
  bot.on("callback_query", async (query) => {
    const chatId = query.message?.chat.id;
    if (!chatId) return;
    const userId = query.from.id;
    const data = query.data ?? "";

    try {
      await bot.answerCallbackQuery(query.id);
    } catch {}

    if (data === "noop") return;

    // ─── Back to home ───
    if (data === "back_to_start") {
      setState(chatId, { step: "idle" });
      await sendWelcome(bot, chatId);
      return;
    }

    // ─── Make TTS ───
    if (data === "make_tts") {
      const imgPath = getImagePath("make_tts");
      const caption = "🎙 *Select a voice:*";
      const kb = { inline_keyboard: voiceKeyboard() };
      if (imgPath && fs.existsSync(imgPath)) {
        await bot.sendPhoto(chatId, imgPath, {
          caption,
          parse_mode: "Markdown",
          reply_markup: kb,
        });
      } else {
        await bot.sendMessage(chatId, caption, {
          parse_mode: "Markdown",
          reply_markup: kb,
        });
      }
      return;
    }

    // ─── Voice selected ───
    if (data.startsWith("voice_")) {
      const voiceId = data.slice(6);
      const voice = VOICE_MAP.get(voiceId);
      if (!voice) return;
      setState(chatId, { step: "idle", voice: voiceId });
      const premium = isPremium(userId);
      const remaining = getRemainingToday(userId);
      const statusLine = premium
        ? "✨ _Premium — unlimited TTS_"
        : `📊 _Free — ${remaining} TTS left today_`;
      const langLabel = voice.lang === "en" ? "🇬🇧 English" : "🇷🇺 Russian";
      const genderLabel = voice.gender === "M" ? "👨 Male" : "👩 Female";
      await bot.sendMessage(
        chatId,
        `*${voice.display}*\n${langLabel}  •  ${genderLabel}\n\n${statusLine}\n\nTap ▶️ *Start TTS* and send your text:`,
        {
          parse_mode: "Markdown",
          reply_markup: {
            inline_keyboard: [
              [{ text: "▶️ Start TTS", callback_data: `start_tts_${voiceId}` }],
              [{ text: "🔙 Back", callback_data: "make_tts" }],
            ],
          },
        },
      );
      return;
    }

    // ─── Start TTS flow ───
    if (data.startsWith("start_tts_")) {
      const voiceId = data.slice(10);
      setState(chatId, { step: "await_tts", voice: voiceId });
      await bot.sendMessage(chatId, "✏️ *Send me the text to convert to speech:*", {
        parse_mode: "Markdown",
        reply_markup: {
          inline_keyboard: [
            [{ text: "❌ Cancel", callback_data: "back_to_start" }],
          ],
        },
      });
      return;
    }

    // ─── Try Again ───
    if (data === "try_again_tts") {
      const { voice: voiceId } = getState(chatId);
      if (!voiceId) {
        await bot.sendMessage(chatId, "🎙 Choose a voice:", {
          reply_markup: { inline_keyboard: voiceKeyboard() },
        });
        return;
      }
      setState(chatId, { step: "await_tts", voice: voiceId });
      await bot.sendMessage(chatId, "✏️ *Send me the text to convert:*", {
        parse_mode: "Markdown",
        reply_markup: {
          inline_keyboard: [
            [{ text: "❌ Cancel", callback_data: "back_to_start" }],
          ],
        },
      });
      return;
    }

    // ─── Settings ───
    if (data === "settings") {
      const premium = isPremium(userId);
      const imgPath = getImagePath("settings");
      const remaining = getRemainingToday(userId);
      const caption = premium
        ? "⚙️ *Settings*\n\n✨ Status: *Premium* — unlimited TTS!"
        : `⚙️ *Settings*\n\n📊 Status: *Free* — ${remaining}/${FREE_DAILY_LIMIT} left today\n\n🌟 Upgrade to *Premium* for unlimited TTS with all 9 voices!`;
      const kb: TelegramBot.InlineKeyboardButton[][] = premium
        ? [[{ text: "🔙 Back", callback_data: "back_to_start" }]]
        : [
            [{ text: "⭐ Buy Premium — 20 Stars", callback_data: "buy_premium" }],
            [{ text: "🔑 Redeem Code", callback_data: "enter_code" }],
            [{ text: "🔙 Back", callback_data: "back_to_start" }],
          ];
      if (imgPath && fs.existsSync(imgPath)) {
        await bot.sendPhoto(chatId, imgPath, {
          caption,
          parse_mode: "Markdown",
          reply_markup: { inline_keyboard: kb },
        });
      } else {
        await bot.sendMessage(chatId, caption, {
          parse_mode: "Markdown",
          reply_markup: { inline_keyboard: kb },
        });
      }
      return;
    }

    // ─── Buy Premium ───
    if (data === "buy_premium") {
      try {
        await bot.sendInvoice(
          chatId,
          "RHVoice TTS Premium",
          "Unlimited text-to-speech with all 9 voices. No daily limits!",
          "rhvoice_premium",
          "",
          "XTR",
          [{ label: "Premium (Lifetime)", amount: 20 }],
        );
      } catch (err) {
        logger.error({ err }, "sendInvoice error");
        await bot.sendMessage(
          chatId,
          "❌ Could not create invoice. Please try again later.",
        );
      }
      return;
    }

    // ─── Enter Code ───
    if (data === "enter_code") {
      setState(chatId, { step: "await_code" });
      await bot.sendMessage(chatId, "🔑 *Enter your premium code:*", {
        parse_mode: "Markdown",
        reply_markup: {
          inline_keyboard: [
            [{ text: "❌ Cancel", callback_data: "back_to_start" }],
          ],
        },
      });
      return;
    }
  });

  // Text messages
  bot.on("message", async (msg) => {
    if (!msg.text || msg.text.startsWith("/")) return;
    const chatId = msg.chat.id;
    const userId = msg.from!.id;
    const s = getState(chatId);

    // ─── Code redemption ───
    if (s.step === "await_code") {
      setState(chatId, { step: "idle" });
      const code = msg.text.trim();
      const result = redeemCode(userId, code);
      await bot.sendMessage(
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
      return;
    }

    // ─── TTS generation ───
    if (s.step === "await_tts") {
      const voiceId = s.voice;
      if (!voiceId) {
        setState(chatId, { step: "idle" });
        await bot.sendMessage(chatId, "⚠️ No voice selected. Please start over.");
        return;
      }

      if (!canGenerate(userId)) {
        await bot.sendMessage(
          chatId,
          `⚠️ *Daily limit reached!*\n\nFree users get ${FREE_DAILY_LIMIT} TTS per day.\nUpgrade to Premium for unlimited access!`,
          {
            parse_mode: "Markdown",
            reply_markup: {
              inline_keyboard: [
                [
                  {
                    text: "⭐ Buy Premium — 20 Stars",
                    callback_data: "buy_premium",
                  },
                ],
                [{ text: "🔑 Redeem Code", callback_data: "enter_code" }],
                [{ text: "🏠 Back", callback_data: "back_to_start" }],
              ],
            },
          },
        );
        return;
      }

      const text = msg.text.trim();
      if (text.length > 1000) {
        await bot.sendMessage(
          chatId,
          "⚠️ Text too long (max 1000 chars). Please shorten it.",
        );
        return;
      }

      setState(chatId, { step: "idle", voice: voiceId });

      let thinkingId: number | undefined;
      try {
        const thinkingMsg = await bot.sendMessage(chatId, "⏳ Generating TTS…");
        thinkingId = thinkingMsg.message_id;
      } catch {}

      try {
        const wavBuffer = await synthesize(text, voiceId);
        incrementCount(userId);
        const voice = VOICE_MAP.get(voiceId)!;
        const premium = isPremium(userId);
        const remaining = getRemainingToday(userId);
        const caption = premium
          ? `🎙 *${voice.display}* · ✨ Premium`
          : `🎙 *${voice.display}* · ${remaining} free TTS left today`;

        await bot.sendVoice(chatId, wavBuffer, {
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

        if (thinkingId) {
          try {
            await bot.deleteMessage(chatId, thinkingId);
          } catch {}
        }
      } catch (err) {
        logger.error({ err }, "TTS error");
        const errMsg = err instanceof Error ? err.message : String(err);
        if (thinkingId) {
          try {
            await bot.editMessageText(`❌ TTS failed: ${errMsg}`, {
              chat_id: chatId,
              message_id: thinkingId,
            });
          } catch {
            await bot.sendMessage(chatId, `❌ TTS failed: ${errMsg}`);
          }
        } else {
          await bot.sendMessage(chatId, `❌ TTS failed: ${errMsg}`);
        }
        setState(chatId, { step: "await_tts", voice: voiceId });
      }
      return;
    }
  });

  // Payments
  bot.on("pre_checkout_query", async (query) => {
    try {
      await bot.answerPreCheckoutQuery(query.id, true);
    } catch (err) {
      logger.error({ err }, "pre_checkout_query error");
    }
  });

  bot.on("successful_payment", async (msg) => {
    if (!msg.from) return;
    const chatId = msg.chat.id;
    const userId = msg.from.id;
    activatePremium(userId, "infinite");
    logger.info({ userId }, "Premium activated via Telegram Stars");
    await bot.sendMessage(
      chatId,
      "✅ *Payment received! Premium activated!*\n\n✨ You now have *unlimited TTS* for life\\.\n\nEnjoy all 9 voices with zero restrictions\\!",
      {
        parse_mode: "MarkdownV2",
        reply_markup: {
          inline_keyboard: [
            [{ text: "🎙 Make TTS", callback_data: "make_tts" }],
          ],
        },
      },
    );
  });

  bot.on("polling_error", (err) => {
    logger.error({ err }, "Polling error");
  });

  return bot;
}
