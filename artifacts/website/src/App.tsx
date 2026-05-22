import { Switch, Route, Router as WouterRouter } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/not-found";

const queryClient = new QueryClient();

const VOICES_EN = ["Alan", "Bdl", "Clb", "Slt"];
const VOICES_RU = ["Анна", "Елена", "Ирина", "Александр", "Анатол"];

function Home() {
  return (
    <div className="min-h-screen bg-[#0d0d1a] text-white font-sans">
      {/* Hero */}
      <section className="relative flex flex-col items-center justify-center px-6 pt-24 pb-20 text-center overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-b from-[#1a0a2e] via-[#0d0d1a] to-[#0d0d1a] pointer-events-none" />
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[600px] h-[400px] bg-violet-600/20 rounded-full blur-[100px] pointer-events-none" />

        <div className="relative z-10 flex flex-col items-center gap-6 max-w-2xl">
          <div className="text-7xl select-none">🎙</div>
          <h1 className="text-5xl md:text-6xl font-extrabold leading-tight tracking-tight">
            <span className="bg-gradient-to-r from-violet-400 to-purple-300 bg-clip-text text-transparent">
              AMVoice
            </span>{" "}
            Bot
          </h1>
          <p className="text-lg md:text-xl text-slate-300 max-w-xl leading-relaxed">
            Text-to-speech on Telegram with natural-sounding voices.
            English & Russian, speed & pitch controls, premium access.
          </p>
          <a
            href="https://t.me/Tts_maker35_bot"
            target="_blank"
            rel="noopener noreferrer"
            className="mt-2 inline-flex items-center gap-3 bg-violet-600 hover:bg-violet-500 active:bg-violet-700 transition-colors px-8 py-4 rounded-2xl font-bold text-lg shadow-lg shadow-violet-900/40"
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor">
              <path d="M12 0C5.373 0 0 5.373 0 12s5.373 12 12 12 12-5.373 12-12S18.627 0 12 0zm5.562 8.248-2.01 9.475c-.148.658-.537.818-1.084.508l-3-2.21-1.447 1.394c-.16.16-.295.295-.605.295l.213-3.053 5.56-5.023c.242-.213-.054-.333-.373-.12l-6.871 4.326-2.962-.924c-.643-.204-.657-.643.136-.953l11.57-4.461c.537-.194 1.006.131.873.746z" />
            </svg>
            Open in Telegram
          </a>
        </div>
      </section>

      {/* Features */}
      <section className="px-6 py-16 max-w-5xl mx-auto">
        <h2 className="text-3xl font-bold text-center mb-10 text-slate-100">
          Features
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {[
            {
              icon: "🌍",
              title: "9 Voices",
              desc: "4 English & 5 Russian voices — preview any voice with the Sample button",
            },
            {
              icon: "🎛️",
              title: "Speed & Pitch",
              desc: "Adjust speech speed (Slow/Normal/Fast) and pitch (Low/Normal/High) per voice",
            },
            {
              icon: "⭐",
              title: "Premium",
              desc: "Upgrade with 20 Telegram Stars for unlimited daily TTS generation",
            },
            {
              icon: "🔑",
              title: "Redeem Codes",
              desc: "Enter a code for instant premium access — no payment required",
            },
          ].map((f) => (
            <div
              key={f.title}
              className="bg-white/5 border border-white/10 rounded-2xl p-6 flex flex-col gap-3 hover:bg-white/8 transition-colors"
            >
              <div className="text-4xl">{f.icon}</div>
              <h3 className="text-lg font-semibold text-white">{f.title}</h3>
              <p className="text-sm text-slate-400 leading-relaxed">{f.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Voices */}
      <section className="px-6 py-16 bg-white/[0.02] border-y border-white/5">
        <div className="max-w-3xl mx-auto">
          <h2 className="text-3xl font-bold text-center mb-10 text-slate-100">
            Available Voices
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-8">
            <div className="flex flex-col gap-4">
              <h3 className="text-lg font-semibold text-slate-300">
                🇬🇧 English
              </h3>
              <div className="flex flex-wrap gap-2">
                {VOICES_EN.map((v) => (
                  <span
                    key={v}
                    className="px-4 py-2 bg-violet-900/40 border border-violet-500/30 rounded-xl text-sm font-medium text-violet-200"
                  >
                    {v}
                  </span>
                ))}
              </div>
            </div>
            <div className="flex flex-col gap-4">
              <h3 className="text-lg font-semibold text-slate-300">
                🇷🇺 Russian
              </h3>
              <div className="flex flex-wrap gap-2">
                {VOICES_RU.map((v) => (
                  <span
                    key={v}
                    className="px-4 py-2 bg-indigo-900/40 border border-indigo-500/30 rounded-xl text-sm font-medium text-indigo-200"
                  >
                    {v}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* How it works */}
      <section className="px-6 py-16 max-w-3xl mx-auto">
        <h2 className="text-3xl font-bold text-center mb-10 text-slate-100">
          How it works
        </h2>
        <div className="flex flex-col gap-6">
          {[
            { n: "1", t: "Start the bot", d: 'Send /start in Telegram to open the main menu' },
            { n: "2", t: "Pick a voice", d: "Choose from 4 English or 5 Russian voices, tap Sample to preview" },
            { n: "3", t: "Adjust settings", d: "Set your preferred speed and pitch before generating" },
            { n: "4", t: "Hear the sample", d: "Test a sample before generating your own text" },
            { n: "5", t: "Receive audio", d: "Send your text and get a voice message back instantly" },
            { n: "6", t: "Cheap premium", d: "Get unlimited usage for just 20 Stars!" },
          ].map((step) => (
            <div
              key={step.n}
              className="flex items-start gap-5 bg-white/5 border border-white/10 rounded-2xl p-5"
            >
              <div className="flex-shrink-0 w-10 h-10 rounded-full bg-violet-600 flex items-center justify-center font-bold text-lg">
                {step.n}
              </div>
              <div>
                <p className="font-semibold text-white">{step.t}</p>
                <p className="text-sm text-slate-400 mt-1">{step.d}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-white/10 px-6 py-10 text-center">
        <p className="text-slate-500 text-sm">
          AMVoice Bot — built with{" "}
          <a
            target="_blank"
            rel="noopener noreferrer"
            className="text-slate-500"
          >
            private-source TTS engine
          </a>
        </p>
      </footer>
    </div>
  );
}

function Router() {
  return (
    <Switch>
      <Route path="/" component={Home} />
      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
          <Router />
        </WouterRouter>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
