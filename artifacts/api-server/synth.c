/*
 * RHVoice synthesis binary.
 * Usage: echo "text" | ./synth_bin <voice> <output.wav> [speed] [pitch]
 *   speed/pitch: float -1.0 to 1.0, default 0.0
 */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define DATA_PATH  "/nix/store/k6vxpiafsbbv3slqzmgk48jmsajzh54q-rhvoice-unstable-2018-02-10/share/RHVoice"

#include "RHVoice.h"

#define SAMPLE_RATE  24000
#define MAX_TEXT     8192

/* ---- audio buffer ---- */
#define AUDIO_INIT   (SAMPLE_RATE * 30)  /* 30 seconds pre-alloc */
static short  *audio_buf = NULL;
static size_t  audio_cap = 0;
static size_t  audio_len = 0;

static int play_speech(const short *samples, unsigned int count, void *ud) {
    if (audio_len + count > audio_cap) {
        size_t new_cap = audio_cap * 2 + count;
        short *tmp = realloc(audio_buf, new_cap * sizeof(short));
        if (!tmp) return 0;
        audio_buf = tmp;
        audio_cap = new_cap;
    }
    memcpy(audio_buf + audio_len, samples, count * sizeof(short));
    audio_len += count;
    return 1;
}

static int noop_word (unsigned int p, unsigned int l, void *u) { return 1; }
static int noop_mark (const char *n, void *u)                  { return 1; }
static int noop_audio(const char *s, void *u)                  { return 1; }

/* ---- WAV writer ---- */
static void write_u32le(FILE *f, unsigned int v) {
    unsigned char b[4] = {v & 0xFF, (v >> 8) & 0xFF, (v >> 16) & 0xFF, (v >> 24) & 0xFF};
    fwrite(b, 1, 4, f);
}
static void write_u16le(FILE *f, unsigned short v) {
    unsigned char b[2] = {v & 0xFF, (v >> 8) & 0xFF};
    fwrite(b, 1, 2, f);
}
static void write_wav(FILE *f, const short *samples, size_t n) {
    unsigned int data_size  = (unsigned int)(n * 2);
    unsigned int chunk_size = 36 + data_size;
    fwrite("RIFF", 1, 4, f);
    write_u32le(f, chunk_size);
    fwrite("WAVE", 1, 4, f);
    fwrite("fmt ", 1, 4, f);
    write_u32le(f, 16);
    write_u16le(f, 1);               /* PCM */
    write_u16le(f, 1);               /* mono */
    write_u32le(f, SAMPLE_RATE);
    write_u32le(f, SAMPLE_RATE * 2); /* byte rate */
    write_u16le(f, 2);               /* block align */
    write_u16le(f, 16);              /* bits per sample */
    fwrite("data", 1, 4, f);
    write_u32le(f, data_size);
    fwrite(samples, 2, n, f);
}

int main(int argc, char *argv[]) {
    if (argc < 3) {
        fprintf(stderr, "Usage: %s <voice> <output.wav> [speed] [pitch]\n", argv[0]);
        return 1;
    }

    const char *voice_name  = argv[1];
    const char *output_path = argv[2];
    double speed = (argc >= 4) ? atof(argv[3]) : 0.0;
    double pitch = (argc >= 5) ? atof(argv[4]) : 0.0;

    /* Read text from stdin */
    char text[MAX_TEXT];
    int  n = 0, c;
    while ((c = getchar()) != EOF && n < MAX_TEXT - 1)
        text[n++] = (char)c;
    text[n] = '\0';

    /* Trim trailing whitespace */
    while (n > 0 && (text[n-1] == '\n' || text[n-1] == '\r' || text[n-1] == ' '))
        text[--n] = '\0';

    if (n == 0) {
        fprintf(stderr, "Error: no text provided\n");
        return 1;
    }

    /* Pre-allocate audio buffer */
    audio_cap = AUDIO_INIT;
    audio_buf = malloc(audio_cap * sizeof(short));
    if (!audio_buf) { fprintf(stderr, "Error: OOM\n"); return 1; }

    /* Set up callbacks */
    RHVoice_callbacks cbs;
    memset(&cbs, 0, sizeof(cbs));
    cbs.play_speech     = play_speech;
    cbs.process_mark    = noop_mark;
    cbs.word_starts     = noop_word;
    cbs.word_ends       = noop_word;
    cbs.sentence_starts = noop_word;
    cbs.sentence_ends   = noop_word;
    cbs.play_audio      = noop_audio;

    RHVoice_init_params init;
    memset(&init, 0, sizeof(init));
    init.data_path      = DATA_PATH;
    init.config_path    = NULL;
    init.resource_paths = NULL;
    init.callbacks      = cbs;
    init.options        = RHVoice_preload_voices;

    RHVoice_tts_engine engine = RHVoice_new_tts_engine(&init);
    if (!engine) {
        fprintf(stderr, "Error: failed to create RHVoice engine\n");
        free(audio_buf);
        return 1;
    }

    RHVoice_synth_params sp;
    memset(&sp, 0, sizeof(sp));
    sp.voice_profile    = voice_name;
    sp.absolute_rate    = speed;
    sp.absolute_pitch   = pitch;
    sp.absolute_volume  = 0.0;
    sp.relative_rate    = 1.0;
    sp.relative_pitch   = 1.0;
    sp.relative_volume  = 1.0;
    sp.punctuation_mode = 0;
    sp.punctuation_list = NULL;
    sp.capitals_mode    = 0;

    RHVoice_message msg = RHVoice_new_message(
        engine, text, (unsigned int)n,
        RHVoice_message_text, &sp, NULL);
    if (!msg) {
        fprintf(stderr, "Error: failed to create message (invalid voice?)\n");
        RHVoice_delete_tts_engine(engine);
        free(audio_buf);
        return 1;
    }

    RHVoice_speak(msg);
    RHVoice_delete_message(msg);
    RHVoice_delete_tts_engine(engine);

    if (audio_len == 0) {
        fprintf(stderr, "Error: no audio generated\n");
        free(audio_buf);
        return 1;
    }

    FILE *out = fopen(output_path, "wb");
    if (!out) {
        fprintf(stderr, "Error: cannot open %s\n", output_path);
        free(audio_buf);
        return 1;
    }
    write_wav(out, audio_buf, audio_len);
    fclose(out);
    free(audio_buf);

    fprintf(stderr, "OK:%zu\n", audio_len);
    return 0;
}
