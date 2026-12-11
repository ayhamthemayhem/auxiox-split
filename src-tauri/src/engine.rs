//! The Python engine's lifecycle: spawn, readiness handshake, logs, exit watch, kill.
//!
//! On launch the shell picks a free port and a 32-byte token, starts the engine and waits
//! for the line `AUXIOX_SPLIT_READY` on its stdout (60 s: a frozen engine unpacks slowly the
//! first time). stdout/stderr go to a rotating log file. The engine's stdin stays open for
//! its lifetime; if the shell dies without cleaning up, stdin closes and the engine exits
//! (`--exit-with-parent`). On Unix the engine leads its own process group, so killing the
//! group also stops its per-job separation processes.
//!
//! Dev: `AUXIOX_SPLIT_ENGINE_URL` (+ `AUXIOX_SPLIT_ENGINE_TOKEN`) points at an engine you started
//! yourself; otherwise debug builds run `uv run python -m auxiox_split_engine` from `engine/`.

use std::fs::{self, File, OpenOptions};
use std::io::{BufRead, BufReader, Write};
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::{Arc, Condvar, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

pub const READY_LINE: &str = "AUXIOX_SPLIT_READY";
const READY_TIMEOUT: Duration = Duration::from_secs(60);
const LOG_ROTATE_BYTES: u64 = 5 * 1024 * 1024;
const LOG_KEEP: usize = 3;

#[derive(Clone, Serialize)]
pub struct EngineInfo {
    pub port: u16,
    pub token: String,
    pub log_dir: String,
}

#[derive(Clone, Serialize)]
struct ExitPayload {
    code: Option<i32>,
    message: String,
}

#[derive(Default)]
enum Phase {
    #[default]
    Stopped,
    Starting,
    Ready,
    Failed(String),
}

struct Running {
    child: Child,
    /// Held open so the engine notices if the shell disappears.
    _stdin: Option<ChildStdin>,
    generation: u64,
}

#[derive(Default)]
struct Inner {
    phase: Phase,
    running: Option<Running>,
    port: Option<u16>,
    token: Option<String>,
    generation: u64,
    /// Set while we are deliberately stopping the engine, so its exit isn't reported as a crash.
    stopping: bool,
}

#[derive(Clone, Default)]
pub struct Engine {
    inner: Arc<(Mutex<Inner>, Condvar)>,
}

fn free_port() -> std::io::Result<u16> {
    Ok(TcpListener::bind(("127.0.0.1", 0))?.local_addr()?.port())
}

fn port_is_free(port: u16) -> bool {
    TcpListener::bind(("127.0.0.1", port)).is_ok()
}

fn new_token() -> String {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).expect("OS random source");
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// `~/Library/Application Support/Auxiox Split`, `%LOCALAPPDATA%\Auxiox Split`, `~/.local/share/Auxiox Split`.
pub fn data_dir() -> PathBuf {
    dirs::data_local_dir().unwrap_or_else(std::env::temp_dir).join("Auxiox Split")
}

pub fn log_dir(app: &AppHandle) -> PathBuf {
    app.path().app_log_dir().unwrap_or_else(|_| data_dir().join("logs"))
}

fn rotate(log: &Path) {
    if fs::metadata(log).map(|m| m.len() < LOG_ROTATE_BYTES).unwrap_or(true) {
        return;
    }
    for i in (1..LOG_KEEP).rev() {
        let _ = fs::rename(log.with_extension(format!("{i}.log")), log.with_extension(format!("{}.log", i + 1)));
    }
    let _ = fs::rename(log, log.with_extension("1.log"));
}

fn open_log(app: &AppHandle) -> Option<Arc<Mutex<File>>> {
    let dir = log_dir(app);
    fs::create_dir_all(&dir).ok()?;
    let path = dir.join("engine.log");
    rotate(&path);
    let file = OpenOptions::new().create(true).append(true).open(path).ok()?;
    Some(Arc::new(Mutex::new(file)))
}

/// The repository's `engine/` folder (dev builds only).
fn dev_engine_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..").join("engine")
}

fn find_on_path(name: &str) -> Option<PathBuf> {
    let mut dirs: Vec<PathBuf> = std::env::var_os("PATH").map(|p| std::env::split_paths(&p).collect()).unwrap_or_default();
    // GUI launches on macOS get a minimal PATH; uv's usual homes.
    if let Some(home) = dirs::home_dir() {
        dirs.push(home.join(".local").join("bin"));
        dirs.push(home.join(".cargo").join("bin"));
    }
    dirs.push(PathBuf::from("/opt/homebrew/bin"));
    dirs.push(PathBuf::from("/usr/local/bin"));
    let exe = if cfg!(windows) { format!("{name}.exe") } else { name.to_string() };
    dirs.into_iter().map(|d| d.join(&exe)).find(|p| p.is_file())
}

fn engine_command(app: &AppHandle, port: u16, token: &str) -> Result<Command, String> {
    let data = data_dir();
    let common = [
        "--port".to_string(),
        port.to_string(),
        "--data-dir".to_string(),
        data.to_string_lossy().into_owned(),
        "--exit-with-parent".to_string(),
    ];
    let mut cmd = if cfg!(debug_assertions) {
        let uv = find_on_path("uv").ok_or("uv isn't installed, so the dev engine can't start. Install uv, or set AUXIOX_SPLIT_ENGINE_URL.")?;
        let mut c = Command::new(uv);
        c.current_dir(dev_engine_dir()).args(["run", "--frozen", "python", "-m", "auxiox_split_engine"]);
        c
    } else {
        let resources = app.path().resource_dir().map_err(|e| e.to_string())?;
        let exe = if cfg!(windows) { "auxiox-split-engine.exe" } else { "auxiox-split-engine" };
        let path = resources.join("auxiox-split-engine").join(exe);
        if !path.is_file() {
            return Err(format!("The separation engine is missing from this install ({}).", path.display()));
        }
        let mut c = Command::new(path);
        // FFmpeg ships next to the app executable (Tauri externalBin).
        if let Some(dir) = std::env::current_exe().ok().and_then(|p| p.parent().map(Path::to_path_buf)) {
            let ff = dir.join(if cfg!(windows) { "ffmpeg.exe" } else { "ffmpeg" });
            if ff.is_file() {
                c.arg("--ffmpeg").arg(ff);
            }
        }
        c
    };
    // The token goes through the environment: other local users can read argv (`ps`), not env.
    cmd.args(common).env("AUXIOX_SPLIT_ENGINE_TOKEN", token).env("PYTHONUNBUFFERED", "1").stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        cmd.process_group(0);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    Ok(cmd)
}

impl Engine {
    /// External engine for development, if configured.
    fn external() -> Option<(u16, String)> {
        let url = std::env::var("AUXIOX_SPLIT_ENGINE_URL").ok()?;
        let port = url.rsplit(':').next()?.trim_end_matches('/').parse().ok()?;
        let token = std::env::var("AUXIOX_SPLIT_ENGINE_TOKEN").unwrap_or_else(|_| "dev".into());
        Some((port, token))
    }

    pub fn start(&self, app: &AppHandle) {
        let (lock, cvar) = &*self.inner;
        let mut inner = lock.lock().unwrap();
        if matches!(inner.phase, Phase::Starting | Phase::Ready) {
            return;
        }
        if let Some((port, token)) = Self::external() {
            inner.port = Some(port);
            inner.token = Some(token);
            inner.phase = Phase::Ready;
            cvar.notify_all();
            return;
        }
        // Keep the port and token across restarts so the UI's client keeps working.
        let port = match inner.port {
            Some(p) if port_is_free(p) => p,
            _ => match free_port() {
                Ok(p) => p,
                Err(e) => {
                    inner.phase = Phase::Failed(format!("No free local port for the engine: {e}"));
                    cvar.notify_all();
                    return;
                }
            },
        };
        let token = inner.token.clone().unwrap_or_else(new_token);
        inner.port = Some(port);
        inner.token = Some(token.clone());
        inner.stopping = false;
        inner.generation += 1;
        let generation = inner.generation;

        let mut cmd = match engine_command(app, port, &token) {
            Ok(c) => c,
            Err(e) => {
                inner.phase = Phase::Failed(e);
                cvar.notify_all();
                return;
            }
        };
        let mut child = match cmd.spawn() {
            Ok(c) => c,
            Err(e) => {
                inner.phase = Phase::Failed(format!("Couldn't start the separation engine: {e}"));
                cvar.notify_all();
                return;
            }
        };
        inner.phase = Phase::Starting;
        let log = open_log(app);
        let pid = child.id();
        let version = app.package_info().version.to_string();
        let stdout = child.stdout.take();
        let stderr = child.stderr.take();
        let stdin = child.stdin.take();
        inner.running = Some(Running { child, _stdin: stdin, generation });
        drop(inner);

        if let Some(out) = stdout {
            let me = self.clone();
            let log = log.clone();
            thread::spawn(move || {
                for line in BufReader::new(out).lines().map_while(Result::ok) {
                    // The handshake line is for the shell; the log gets a line a person can read.
                    if line.trim() == READY_LINE {
                        me.mark_ready(generation);
                        write_log(&log, &format!("--- Auxiox Split {version}: engine ready (pid {pid}, port {port})"));
                        continue;
                    }
                    write_log(&log, &line);
                }
            });
        }
        if let Some(err) = stderr {
            let log = log.clone();
            thread::spawn(move || {
                for line in BufReader::new(err).lines().map_while(Result::ok) {
                    write_log(&log, &line);
                }
            });
        }
        let me = self.clone();
        let app = app.clone();
        thread::spawn(move || me.watch(app, generation));
    }

    fn mark_ready(&self, generation: u64) {
        let (lock, cvar) = &*self.inner;
        let mut inner = lock.lock().unwrap();
        if inner.generation == generation {
            inner.phase = Phase::Ready;
            cvar.notify_all();
        }
    }

    /// Polls the child; reports an unexpected exit to the UI as `engine://exited`.
    fn watch(&self, app: AppHandle, generation: u64) {
        loop {
            thread::sleep(Duration::from_millis(300));
            let (lock, cvar) = &*self.inner;
            let mut inner = lock.lock().unwrap();
            if inner.generation != generation {
                return;
            }
            let Some(running) = inner.running.as_mut() else { return };
            match running.child.try_wait() {
                Ok(Some(status)) => {
                    let expected = inner.stopping;
                    let was_starting = matches!(inner.phase, Phase::Starting);
                    inner.running = None;
                    let message = if was_starting {
                        "The separation engine didn't start.".to_string()
                    } else {
                        "The separation engine stopped unexpectedly.".to_string()
                    };
                    inner.phase = if expected { Phase::Stopped } else { Phase::Failed(message.clone()) };
                    cvar.notify_all();
                    drop(inner);
                    if !expected {
                        log::warn!("engine exited: {status}");
                        let _ = app.emit("engine://exited", ExitPayload { code: status.code(), message });
                    }
                    return;
                }
                Ok(None) => {}
                Err(_) => return,
            }
        }
    }

    /// Blocks until the engine is ready (or failed / timed out).
    pub fn wait_ready(&self, log_dir: &Path) -> Result<EngineInfo, String> {
        let (lock, cvar) = &*self.inner;
        let deadline = Instant::now() + READY_TIMEOUT;
        let mut inner = lock.lock().unwrap();
        loop {
            match &inner.phase {
                Phase::Ready => {
                    return Ok(EngineInfo {
                        port: inner.port.unwrap_or_default(),
                        token: inner.token.clone().unwrap_or_default(),
                        log_dir: log_dir.to_string_lossy().into_owned(),
                    })
                }
                Phase::Failed(msg) => return Err(msg.clone()),
                Phase::Stopped => return Err("The separation engine isn't running.".into()),
                Phase::Starting => {}
            }
            let now = Instant::now();
            if now >= deadline {
                return Err("The separation engine didn't start within 60 seconds.".into());
            }
            inner = cvar.wait_timeout(inner, deadline - now).unwrap().0;
        }
    }

    /// Terminates the engine and every process it started (its job processes included).
    pub fn stop(&self) {
        let (lock, cvar) = &*self.inner;
        let mut inner = lock.lock().unwrap();
        inner.stopping = true;
        if let Some(mut running) = inner.running.take() {
            let _ = running.generation;
            terminate(&mut running.child);
        }
        inner.phase = Phase::Stopped;
        cvar.notify_all();
    }

    pub fn restart(&self, app: &AppHandle) {
        self.stop();
        self.start(app);
    }
}

fn write_log(log: &Option<Arc<Mutex<File>>>, line: &str) {
    if let Some(file) = log {
        if let Ok(mut f) = file.lock() {
            let _ = writeln!(f, "{line}");
        }
    }
}

#[cfg(unix)]
fn terminate(child: &mut Child) {
    let pgid = child.id() as i32;
    // SIGTERM the whole group (engine + job processes), give it a moment, then SIGKILL.
    unsafe {
        libc_kill(-pgid, 15);
    }
    let deadline = Instant::now() + Duration::from_millis(2500);
    while Instant::now() < deadline {
        if let Ok(Some(_)) = child.try_wait() {
            break;
        }
        thread::sleep(Duration::from_millis(50));
    }
    unsafe {
        libc_kill(-pgid, 9);
    }
    let _ = child.wait();
}

#[cfg(unix)]
extern "C" {
    #[link_name = "kill"]
    fn libc_kill(pid: i32, sig: i32) -> i32;
}

#[cfg(windows)]
fn terminate(child: &mut Child) {
    // `taskkill /T` ends the process tree (the engine's job processes too).
    let _ = Command::new("taskkill").args(["/PID", &child.id().to_string(), "/T", "/F"]).status();
    let _ = child.kill();
    let _ = child.wait();
}
