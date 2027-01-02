# Speech regression recordings

Google's [FLEURS dataset](https://huggingface.co/datasets/google/fleurs) is licensed
under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The recordings and
reference text come from [Nous Research's hermes-asr test set](https://github.com/NousResearch/hermes-asr/tree/bf5127252dd1d8854968869e32fd2f8fefb3c9e8/tests/clips).
Nous converted the recordings to mono 16 kHz 16-bit WAV and joined several
recordings for each long Dutch example. We also take a one-second excerpt of the
Italian recording during the test.

The four bundled languages are checked into this directory so packaged builds
can test real speech offline. The other recordings are fetched only by the
multilingual test. No test recordings are included in the desktop app.
