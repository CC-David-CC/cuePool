//! Portable fixture models from rustjay-lighting 0.1.0.

pub mod color;
pub mod look;
pub mod overlap;
pub mod scan;

mod dmx {
    pub const DMX_UNIVERSE_SIZE: usize = 512;
}

pub use color::{
    ChannelRole, FixtureProfile, ProfileId, SegmentColor, WhiteMode, builtin_profiles,
    color_pipeline,
};
pub use look::{FixtureLook, render_look};
pub use overlap::{Overlap, PatchSpan, find_overlaps, segment_spans};
pub use scan::{Axis, Corner, ScanOrder, demux_tile};
