//! Native drag-out of a stem file from the Results screen into Finder or a DAW.
//!
//! The webview can only drag in-page data, so the UI cancels the HTML5 drag and asks the shell to
//! start an AppKit dragging session carrying the real file URL while the mouse is still down.
//! macOS only for now; other platforms report "unsupported" and the UI keeps "Reveal".

use std::path::Path;

#[tauri::command]
pub fn start_drag(window: tauri::WebviewWindow, path: String) -> Result<(), String> {
    let file = Path::new(&path);
    if !file.is_absolute() || !file.is_file() {
        return Err(format!("not a file: {path}"));
    }
    platform::start(window, path)
}

#[cfg(target_os = "macos")]
mod platform {
    use std::cell::OnceCell;

    use objc2::rc::Retained;
    use objc2::runtime::{AnyObject, NSObject, NSObjectProtocol, ProtocolObject};
    use objc2::{define_class, msg_send, AnyThread, MainThreadMarker, MainThreadOnly};
    use objc2_app_kit::{
        NSApplication, NSDragOperation, NSDraggingContext, NSDraggingItem, NSDraggingSession, NSDraggingSource, NSView,
        NSWorkspace,
    };
    use objc2_foundation::{NSArray, NSPoint, NSRect, NSSize, NSString, NSURL};

    define_class!(
        // SAFETY: NSObject has no subclassing requirements and DragSource has no Drop impl.
        #[unsafe(super(NSObject))]
        #[thread_kind = MainThreadOnly]
        #[name = "AuxioxSplitDragSource"]
        struct DragSource;

        unsafe impl NSObjectProtocol for DragSource {}

        unsafe impl NSDraggingSource for DragSource {
            #[unsafe(method(draggingSession:sourceOperationMaskForDraggingContext:))]
            fn source_operation_mask(&self, _session: &NSDraggingSession, _context: NSDraggingContext) -> NSDragOperation {
                // Copy: the stem stays in the output folder.
                NSDragOperation::Copy
            }
        }
    );

    impl DragSource {
        fn new(mtm: MainThreadMarker) -> Retained<Self> {
            let this = Self::alloc(mtm).set_ivars(());
            unsafe { msg_send![super(this), init] }
        }
    }

    thread_local! {
        // One source for the app's lifetime; AppKit doesn't promise to retain it during a session.
        static SOURCE: OnceCell<Retained<DragSource>> = const { OnceCell::new() };
    }

    const ICON: f64 = 64.0;

    fn begin(mtm: MainThreadMarker, view: &NSView, path: &str) -> Result<(), String> {
        let event = NSApplication::sharedApplication(mtm).currentEvent().ok_or("no mouse event to drag from")?;
        let ns_path = NSString::from_str(path);
        let url = NSURL::fileURLWithPath(&ns_path);
        let item = NSDraggingItem::initWithPasteboardWriter(NSDraggingItem::alloc(), ProtocolObject::from_ref(&*url));

        let at = view.convertPoint_fromView(event.locationInWindow(), None);
        let frame = NSRect::new(NSPoint::new(at.x - ICON / 2.0, at.y - ICON / 2.0), NSSize::new(ICON, ICON));
        let icon = NSWorkspace::sharedWorkspace().iconForFile(&ns_path);
        let contents: &AnyObject = &icon;
        unsafe { item.setDraggingFrame_contents(frame, Some(contents)) };

        SOURCE.with(|cell| {
            let source = cell.get_or_init(|| DragSource::new(mtm));
            let items = NSArray::from_retained_slice(&[item]);
            view.beginDraggingSessionWithItems_event_source(&items, &event, ProtocolObject::from_ref(&**source));
        });
        Ok(())
    }

    fn on_main(window: &tauri::WebviewWindow, mtm: MainThreadMarker, path: &str) -> Result<(), String> {
        let ptr = window.ns_view().map_err(|e| e.to_string())?;
        // SAFETY: Tauri hands back the window's live content view; we only borrow it on the main thread.
        let view = unsafe { (ptr as *const NSView).as_ref() }.ok_or("window has no view")?;
        begin(mtm, view, path)
    }

    pub fn start(window: tauri::WebviewWindow, path: String) -> Result<(), String> {
        // Synchronous commands normally arrive on the main thread; hop there if this one didn't.
        if let Some(mtm) = MainThreadMarker::new() {
            return on_main(&window, mtm, &path);
        }
        let target = window.clone();
        window
            .run_on_main_thread(move || {
                if let Some(mtm) = MainThreadMarker::new() {
                    if let Err(e) = on_main(&target, mtm, &path) {
                        log::warn!("drag-out failed: {e}");
                    }
                }
            })
            .map_err(|e| e.to_string())
    }
}

#[cfg(not(target_os = "macos"))]
mod platform {
    pub fn start(_window: tauri::WebviewWindow, _path: String) -> Result<(), String> {
        Err("unsupported".into())
    }
}
