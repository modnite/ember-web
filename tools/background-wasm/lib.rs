//! The desktop app's background blur, as WebAssembly. build.sh puts background.rs and person.rs from the desktop app next to this file.
mod background;
mod person;

use background::{Background, BackgroundFilter};

struct State {
    filter: BackgroundFilter,
    picture: Vec<u8>,
}

static mut STATE: Option<State> = None;

#[allow(static_mut_refs)]
fn state() -> &'static mut State {
    // One thread: a web worker owns the whole module.
    unsafe { STATE.get_or_insert_with(|| State { filter: BackgroundFilter::new(), picture: Vec::new() }) }
}

/// Where to put a picture of w x h (RGBA).
#[no_mangle]
pub extern "C" fn picture(w: usize, h: usize) -> *mut u8 {
    let s = state();
    s.picture.resize(w * h * 4, 0);
    s.picture.as_mut_ptr()
}

/// Changes the picture in place. colour: -1 blurs the room, otherwise 0xRRGGBB stands there. 0: it could not, so the picture must not be used.
#[no_mangle]
pub extern "C" fn apply(w: usize, h: usize, colour: i32, rate: u32) -> u32 {
    let s = state();
    let what = if colour < 0 { Background::Blur } else { Background::Colour([(colour >> 16) as u8, (colour >> 8) as u8, colour as u8]) };
    s.filter.keeping_up(rate).apply(&mut s.picture, w, h, what) as u32
}
