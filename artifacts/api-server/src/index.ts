import app from "./app";
import { logger } from "./lib/logger";
import { prepareImages } from "./lib/imagePrep";
import { startBot } from "./lib/bot";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }
  logger.info({ port }, "Server listening");
});

// Prepare images with text overlays, then start the Telegram bot
prepareImages()
  .then(() => {
    logger.info("Images prepared with text overlays");
  })
  .catch((err) => {
    logger.error({ err }, "Image preparation failed (continuing anyway)");
  })
  .finally(() => {
    try {
      startBot();
    } catch (err) {
      logger.error({ err }, "Failed to start bot");
    }
  });
