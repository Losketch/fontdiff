mod diff;
mod font;
mod hash;
mod html;
#[cfg(target_arch = "wasm32")]
mod wasm;
#[cfg(any(target_arch = "wasm32", test))]
mod font_map;

pub use diff::diff_fonts;
pub use font::{glyph_to_char, init_font_info, FontInfo};
pub use html::{generate_html_report, generate_html_string, HtmlOptions};

#[derive(Debug, Default)]
pub struct FontDiff {
    pub added: Vec<String>,
    pub removed: Vec<String>,
    pub changed: Vec<String>,
    pub renamed: Vec<(String, String)>,
    pub modified: Vec<(String, String)>,
}

// One comparison result is shared by the CLI and WASM reporting paths.
// Keep parsing/diffing separate from HTML rendering without a generic pipeline.
pub struct FontComparison {
    pub old: FontInfo,
    pub new: FontInfo,
    pub diff: FontDiff,
}

pub fn compare_font_data(
    old_data: &[u8],
    new_data: &[u8],
) -> Result<FontComparison, Box<dyn std::error::Error>> {
    compare_font_data_with_changes(old_data, new_data).map(|(comparison, _)| comparison)
}

fn compare_font_data_with_changes(
    old_data: &[u8],
    new_data: &[u8],
) -> Result<(FontComparison, Vec<diff::GlyphChange>), Box<dyn std::error::Error>> {
    let old = init_font_info(skrifa::font::FontRef::new(old_data)?);
    let new = init_font_info(skrifa::font::FontRef::new(new_data)?);
    let changes = diff::diff_glyphs(&old, &new);
    let diff = diff::summarize_changes(&old, &new, &changes);
    Ok((FontComparison { old, new, diff }, changes))
}

// Prefer font signatures over filenames: browser uploads may have arbitrary
// names, and OpenType CFF fonts require font/otf rather than font/ttf.
pub fn font_mime_type(data: &[u8]) -> &'static str {
    if data.starts_with(b"OTTO") {
        "font/otf"
    } else {
        "font/ttf"
    }
}

pub fn run_diff_core(
    old_data: &[u8],
    new_data: &[u8],
) -> Result<String, Box<dyn std::error::Error>> {
    let comparison = compare_font_data(old_data, new_data)?;
    Ok(render_comparison_html(old_data, new_data, &comparison))
}

fn render_comparison_html(old_data: &[u8], new_data: &[u8], comparison: &FontComparison) -> String {
    generate_html_report(
        old_data,
        new_data,
        &comparison.old,
        &comparison.new,
        &comparison.diff,
        HtmlOptions {
            old_mime: font_mime_type(old_data),
            new_mime: font_mime_type(new_data),
            ..HtmlOptions::default()
        },
    )
}

#[cfg(target_arch = "wasm32")]
pub use wasm::{compare_fonts_wasm, diff_fonts_wasm, font_map_wasm};
