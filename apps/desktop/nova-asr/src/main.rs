//! Recognizes speech for the desktop app over stdin and stdout. It opens no
//! port, reads no network and exits when the app closes stdin.
//!
//! Request: a little-endian u32 with the length of a JSON header, the header,
//! then `samples` signed 16-bit mono samples at 16 kHz.
//! Reply: one line of JSON with the same `id`.

use std::fs::File;
use std::io::{self, BufReader, Read, Write};
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use flate2::read::GzDecoder;
use tinyasr::{DEFAULT_BEAM, Files, Models, Transcription, lid};

const MAX_HEADER: usize = 64 * 1024;
const MAX_MODEL: u64 = 128 * 1024 * 1024;
const MAX_SAMPLES: usize = 16_000 * 120;

#[derive(Deserialize)]
struct Request {
    id: u64,
    samples: usize,
    /// Installed packs. The detector chooses among their languages.
    packs: Vec<Pack>,
    /// Installed languages to prefer for ambiguous short commands.
    #[serde(default)]
    preferred: Vec<String>,
    /// Recognize in this language without detection.
    language: Option<String>,
}

#[derive(Deserialize)]
struct Pack {
    path: PathBuf,
    languages: Vec<String>,
}

#[derive(Serialize)]
struct Reply {
    id: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    text: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    language: Option<String>,
    /// The likeliest language among all the detector knows, installed or not.
    #[serde(skip_serializing_if = "Option::is_none")]
    detected: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    confidence: Option<f32>,
    short: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}

struct Engine {
    vad: Vec<u8>,
    detector: lid::Model,
    threads: usize,
    loaded: Option<(PathBuf, Models)>,
}

impl Engine {
    fn models(&mut self, path: &Path) -> Result<&Models, String> {
        if self.loaded.as_ref().is_none_or(|(current, _)| current != path) {
            self.loaded = None;
            let mut models = Models::load(Files { asr: &unpack(path).map_err(|error| error.to_string())?, vad: &self.vad })?;
            models.set_threads(self.threads);
            self.loaded = Some((path.to_owned(), models));
        }
        Ok(&self.loaded.as_ref().expect("loaded above").1)
    }

    fn recognize(&mut self, request: &Request, audio: &[f32]) -> Result<Reply, String> {
        let mut reply = Reply { id: request.id, text: Some(String::new()), language: None, detected: None, confidence: None, short: false, error: None };
        let language = match &request.language {
            Some(language) => language.clone(),
            None => {
                let Some((code, confidence)) = self.detector.detect(audio, &[]) else {
                    return Ok(reply); // No speech.
                };
                reply.detected = Some(code.clone());
                reply.confidence = Some(confidence);
                // Count speech, excluding pauses and the silence around a command.
                let speech = self.detector.speech_ranges(audio).map_or(audio.len(), |ranges| {
                    ranges.iter().map(|(start, end)| end - start).sum()
                });
                reply.short = speech <= 24_000; // 1.5 s at 16 kHz
                let mut candidates: Vec<&str> = request.packs.iter()
                    .flat_map(|pack| pack.languages.iter().map(String::as_str)).collect();
                if reply.short && confidence < 0.8 && !request.preferred.is_empty() {
                    candidates.retain(|code| request.preferred.iter().any(|hint| hint == code));
                }
                if candidates.contains(&code.as_str()) {
                    code
                } else if let Some((language, _)) = self.detector.detect(audio, &candidates) {
                    language
                } else {
                    return Ok(reply);
                }
            }
        };
        let pack = request.packs.iter().find(|pack| pack.languages.contains(&language))
            .ok_or("no installed pack has this language")?;
        let models = self.models(&pack.path)?;
        let mut transcription = Transcription::new(models, &language, DEFAULT_BEAM)?;
        transcription.push(audio);
        transcription.finish();
        let mut text = String::new();
        for word in transcription.by_ref().flatten() {
            if !text.is_empty() && !word.join { text.push(' '); }
            text.push_str(&word.text);
        }
        reply.text = Some(text);
        reply.language = Some(language);
        Ok(reply)
    }
}

/// Packs and the detector stay compressed on disk, as published.
fn unpack(path: &Path) -> io::Result<Vec<u8>> {
    let mut bytes = Vec::new();
    GzDecoder::new(File::open(path)?).take(MAX_MODEL).read_to_end(&mut bytes)?;
    Ok(bytes)
}

fn read_request(input: &mut impl Read) -> io::Result<Option<(Request, Vec<f32>)>> {
    let mut length = [0u8; 4];
    match input.read_exact(&mut length) {
        Err(error) if error.kind() == io::ErrorKind::UnexpectedEof => return Ok(None),
        other => other?,
    }
    let length = u32::from_le_bytes(length) as usize;
    let invalid = |message: &str| io::Error::new(io::ErrorKind::InvalidData, message.to_owned());
    if length > MAX_HEADER { return Err(invalid("header too long")); }
    let mut header = vec![0; length];
    input.read_exact(&mut header)?;
    let request: Request = serde_json::from_slice(&header)?;
    if request.samples > MAX_SAMPLES { return Err(invalid("recording too long")); }
    let mut pcm = vec![0; request.samples * 2];
    input.read_exact(&mut pcm)?;
    let audio = pcm.chunks_exact(2).map(|b| f32::from(i16::from_le_bytes([b[0], b[1]])) / 32768.0).collect();
    Ok(Some((request, audio)))
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args == ["--help"] {
        println!("openadminos-asr VAD_MODEL DETECTOR_MODEL THREADS");
        return Ok(());
    }
    let [vad, detector, threads] = args.as_slice() else { return Err("expected VAD_MODEL DETECTOR_MODEL THREADS".into()) };
    let threads = threads.parse::<usize>()?.clamp(1, 16);
    let vad = std::fs::read(vad)?;
    let mut detector = lid::Model::from_bytes(&unpack(Path::new(detector))?)?;
    detector.set_vad(&vad)?;
    detector.set_threads(threads);
    let mut engine = Engine { vad, detector, threads, loaded: None };
    let mut input = BufReader::new(io::stdin().lock());
    let mut output = io::stdout().lock();
    writeln!(output, "{{\"ready\":true}}")?;
    output.flush()?;
    while let Some((request, audio)) = read_request(&mut input)? {
        let reply = engine.recognize(&request, &audio).unwrap_or_else(|error| Reply {
            id: request.id, text: None, language: None, detected: None, confidence: None, short: false, error: Some(error),
        });
        serde_json::to_writer(&mut output, &reply)?;
        output.write_all(b"\n")?;
        output.flush()?;
    }
    Ok(())
}
