# Neon Pulse audio credits

- Announcer clips (`assets/announcer/countdown.mp3`, `time.mp3`, `record.mp3`) were synthesized locally with **Piper TTS 1.4.1**, GPL-3.0, using **`en_US-ljspeech-medium`** (US English, single-speaker) from the **rhasspy/piper-voices** repository, revision `890beba2eedb4aa016bdea94cd4f8b0b47dfd359` (repository metadata: MIT). The voice model card identifies the training data as the **public-domain LJ Speech Dataset**. The Piper executable, model weights, and source recordings are not shipped in the game. Only the three generated lines are included.
- Piper source/license: `https://github.com/OHF-Voice/piper1-gpl/tree/v1.4.1`. Voice model card: `https://huggingface.co/rhasspy/piper-voices/blob/890beba2eedb4aa016bdea94cd4f8b0b47dfd359/en/en_US/ljspeech/medium/MODEL_CARD`. Dataset: `https://keithito.com/LJ-Speech-Dataset/`.
- Voice model SHA-256: `6f52a751e2349abe7a76735eb09dc1875298c77ea2342ffd2fef79ff81b87f22`. MP3s were trimmed and attenuated 12 dB with FFmpeg. No proprietary voice or paid service was used.
- Gameplay cue and beat sounds are synthesized by the game with Web Audio; no third-party recordings or music are included.
