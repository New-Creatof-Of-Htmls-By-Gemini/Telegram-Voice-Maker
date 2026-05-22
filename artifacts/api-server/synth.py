#!/usr/bin/env python3
"""
RHVoice synthesis script via libRHVoice.so (ctypes).
Usage: echo "text" | python3 synth.py <voice_name> <output.wav>
"""
import sys
import ctypes
import wave
import struct
import os

RHVOICE_NIX = "k6vxpiafsbbv3slqzmgk48jmsajzh54q-rhvoice-unstable-2018-02-10"
LIB_PATH = f"/nix/store/{RHVOICE_NIX}/lib/libRHVoice.so"
DATA_PATH = f"/nix/store/{RHVOICE_NIX}/share/RHVoice"
SAMPLE_RATE = 24000

if not os.path.exists(LIB_PATH):
    print(f"RHVoice library not found at {LIB_PATH}", file=sys.stderr)
    sys.exit(1)

try:
    lib = ctypes.CDLL(LIB_PATH)
except OSError as e:
    print(f"Error loading RHVoice: {e}", file=sys.stderr)
    sys.exit(1)

# Callback types matching RHVoice.h
PLAY_SPEECH_CB  = ctypes.CFUNCTYPE(ctypes.c_int, ctypes.POINTER(ctypes.c_short), ctypes.c_uint, ctypes.c_void_p)
PROCESS_MARK_CB = ctypes.CFUNCTYPE(ctypes.c_int, ctypes.c_char_p, ctypes.c_void_p)
WORD_CB         = ctypes.CFUNCTYPE(ctypes.c_int, ctypes.c_uint, ctypes.c_uint, ctypes.c_void_p)
PLAY_AUDIO_CB   = ctypes.CFUNCTYPE(ctypes.c_int, ctypes.c_char_p, ctypes.c_void_p)

class RHVoice_callbacks(ctypes.Structure):
    _fields_ = [
        ("play_speech",     PLAY_SPEECH_CB),
        ("process_mark",    PROCESS_MARK_CB),
        ("word_starts",     WORD_CB),
        ("word_ends",       WORD_CB),
        ("sentence_starts", WORD_CB),
        ("sentence_ends",   WORD_CB),
        ("play_audio",      PLAY_AUDIO_CB),
    ]

class RHVoice_init_params(ctypes.Structure):
    _fields_ = [
        ("data_path",       ctypes.c_char_p),
        ("config_path",     ctypes.c_char_p),
        ("resource_paths",  ctypes.POINTER(ctypes.c_char_p)),
        ("callbacks",       RHVoice_callbacks),
        ("options",         ctypes.c_uint),
    ]

class RHVoice_synth_params(ctypes.Structure):
    _fields_ = [
        ("voice_profile",     ctypes.c_char_p),
        ("absolute_rate",     ctypes.c_double),
        ("absolute_pitch",    ctypes.c_double),
        ("absolute_volume",   ctypes.c_double),
        ("relative_rate",     ctypes.c_double),
        ("relative_pitch",    ctypes.c_double),
        ("relative_volume",   ctypes.c_double),
        ("punctuation_mode",  ctypes.c_int),
        ("punctuation_list",  ctypes.c_char_p),
        ("capitals_mode",     ctypes.c_int),
    ]

# Function signatures
lib.RHVoice_new_tts_engine.restype  = ctypes.c_void_p
lib.RHVoice_new_tts_engine.argtypes = [ctypes.POINTER(RHVoice_init_params)]

lib.RHVoice_new_message.restype  = ctypes.c_void_p
lib.RHVoice_new_message.argtypes = [
    ctypes.c_void_p,
    ctypes.c_char_p,
    ctypes.c_uint,
    ctypes.c_int,
    ctypes.POINTER(RHVoice_synth_params),
    ctypes.c_void_p,
]

lib.RHVoice_speak.restype  = ctypes.c_int
lib.RHVoice_speak.argtypes = [ctypes.c_void_p]

lib.RHVoice_delete_message.restype    = None
lib.RHVoice_delete_message.argtypes   = [ctypes.c_void_p]
lib.RHVoice_delete_tts_engine.restype = None
lib.RHVoice_delete_tts_engine.argtypes= [ctypes.c_void_p]

audio_samples = []

def _play_speech(samples, count, user_data):
    for i in range(count):
        audio_samples.append(samples[i])
    return 1

def _dummy_word(pos, length, user_data): return 1
def _dummy_mark(name, user_data): return 1
def _dummy_audio(src, user_data): return 1

def synthesize(text: str, voice_name: str, output_path: str):
    global audio_samples
    audio_samples = []

    play_cb  = PLAY_SPEECH_CB(_play_speech)
    mark_cb  = PROCESS_MARK_CB(_dummy_mark)
    word_cb  = WORD_CB(_dummy_word)
    audio_cb = PLAY_AUDIO_CB(_dummy_audio)

    callbacks = RHVoice_callbacks(
        play_speech=play_cb, process_mark=mark_cb,
        word_starts=word_cb, word_ends=word_cb,
        sentence_starts=word_cb, sentence_ends=word_cb,
        play_audio=audio_cb,
    )
    init_params = RHVoice_init_params(
        data_path=DATA_PATH.encode("utf-8"),
        config_path=None, resource_paths=None,
        callbacks=callbacks, options=1,
    )

    engine = lib.RHVoice_new_tts_engine(ctypes.byref(init_params))
    if not engine:
        raise RuntimeError("Failed to create RHVoice engine")

    try:
        synth_params = RHVoice_synth_params(
            voice_profile=voice_name.encode("utf-8"),
            absolute_rate=0.0, absolute_pitch=0.0, absolute_volume=0.0,
            relative_rate=1.0, relative_pitch=1.0, relative_volume=1.0,
            punctuation_mode=0, punctuation_list=None, capitals_mode=0,
        )
        text_bytes = text.encode("utf-8")
        message = lib.RHVoice_new_message(
            engine, text_bytes, len(text_bytes), 0,
            ctypes.byref(synth_params), None,
        )
        if not message:
            raise RuntimeError("Failed to create message — voice may not exist")
        try:
            lib.RHVoice_speak(message)
        finally:
            lib.RHVoice_delete_message(message)

        if not audio_samples:
            raise RuntimeError("No audio generated")

        with wave.open(output_path, "w") as wav:
            wav.setnchannels(1)
            wav.setsampwidth(2)
            wav.setframerate(SAMPLE_RATE)
            wav.writeframes(struct.pack(f"<{len(audio_samples)}h", *audio_samples))
    finally:
        lib.RHVoice_delete_tts_engine(engine)

if __name__ == "__main__":
    if len(sys.argv) < 3:
        print("Usage: python3 synth.py <voice> <output.wav>", file=sys.stderr)
        sys.exit(1)
    voice  = sys.argv[1]
    output = sys.argv[2]
    text   = sys.stdin.read().strip()
    if not text:
        print("No text provided", file=sys.stderr)
        sys.exit(1)
    try:
        synthesize(text, voice, output)
        print(f"OK:{len(audio_samples)}", file=sys.stderr)
    except Exception as e:
        print(f"Error: {e}", file=sys.stderr)
        sys.exit(1)
