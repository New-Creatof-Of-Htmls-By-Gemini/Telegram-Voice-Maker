import { spawn } from "child_process";
import * as path from "path";
import * as os from "os";
import * as fs from "fs";
import * as crypto from "crypto";
import { logger } from "./logger";

const SYNTH_SCRIPT = path.join(__dirname, "..", "synth.py");

export async function synthesize(text: string, voice: string): Promise<Buffer> {
  const tmpFile = path.join(
    os.tmpdir(),
    `rhvoice_${crypto.randomBytes(8).toString("hex")}.wav`,
  );

  return new Promise((resolve, reject) => {
    logger.info({ voice, textLen: text.length }, "Starting TTS synthesis");

    const proc = spawn("python3", [SYNTH_SCRIPT, voice, tmpFile], {
      env: { ...process.env },
    });

    proc.stdin.write(text, "utf8");
    proc.stdin.end();

    let stderrOut = "";
    proc.stderr.on("data", (d: Buffer) => {
      stderrOut += d.toString();
    });

    proc.on("close", (code: number | null) => {
      if (code === 0) {
        try {
          const data = fs.readFileSync(tmpFile);
          try {
            fs.unlinkSync(tmpFile);
          } catch {}
          logger.info({ voice, bytes: data.length }, "TTS synthesis complete");
          resolve(data);
        } catch (err) {
          reject(new Error(`Failed to read WAV output: ${err}`));
        }
      } else {
        try {
          fs.unlinkSync(tmpFile);
        } catch {}
        reject(
          new Error(
            `Synthesis failed (exit ${code}): ${stderrOut.trim() || "unknown error"}`,
          ),
        );
      }
    });

    proc.on("error", (err: Error) => {
      reject(new Error(`Spawn error: ${err.message}`));
    });
  });
}
