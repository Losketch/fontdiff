use crate::{
    compare_font_data_with_changes,
    diff::{glyph_name, ChangeKind, GlyphChange},
    render_comparison_html, run_diff_core, FontInfo,
};
use js_sys::{Array, Object, Reflect};
use read_fonts::types::GlyphId;
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub fn diff_fonts_wasm(old_data: &[u8], new_data: &[u8]) -> Result<String, JsValue> {
    console_error_panic_hook::set_once();
    run_diff_core(old_data, new_data).map_err(|error| JsValue::from_str(&error.to_string()))
}

// Plain JS objects/arrays can cross the Worker boundary without a second parse
// or an exported WASM object whose lifetime the JavaScript caller must manage.
#[wasm_bindgen]
pub fn compare_fonts_wasm(old_data: &[u8], new_data: &[u8]) -> Result<JsValue, JsValue> {
    console_error_panic_hook::set_once();
    let (comparison, mut changes) = compare_font_data_with_changes(old_data, new_data)
        .map_err(|error| JsValue::from_str(&error.to_string()))?;
    // Match the legacy report's name ordering, with a deterministic GID tie-break.
    changes.sort_by_cached_key(|change| {
        (
            change.old.map(|gid| glyph_name(&comparison.old, gid)),
            change.new.map(|gid| glyph_name(&comparison.new, gid)),
            change.old.map(|gid| gid.to_u32()),
            change.new.map(|gid| gid.to_u32()),
        )
    });
    let groups = Object::new();
    let categories = [
        ChangeKind::Modified,
        ChangeKind::Changed,
        ChangeKind::Renamed,
        ChangeKind::Added,
        ChangeKind::Removed,
    ];
    let arrays: [(ChangeKind, Array); 5] = categories.map(|kind| (kind, Array::new()));
    for (kind, rows) in &arrays {
        set(&groups, kind.key(), rows.as_ref())?;
    }
    for change in changes {
        let row = change_object(&comparison.old, &comparison.new, &change)?;
        let (_, rows) = arrays
            .iter()
            .find(|(kind, _)| *kind == change.kind)
            .unwrap();
        rows.push(row.as_ref());
    }
    let result = Object::new();
    set(&result, "changes", groups.as_ref())?;
    let report = render_comparison_html(old_data, new_data, &comparison);
    set(&result, "report", &JsValue::from_str(&report))?;
    Ok(result.into())
}

fn set(object: &Object, key: &str, value: &JsValue) -> Result<(), JsValue> {
    if Reflect::set(object.as_ref(), &JsValue::from_str(key), value)? {
        Ok(())
    } else {
        Err(JsValue::from_str("Unable to construct comparison result"))
    }
}

fn change_object(old: &FontInfo, new: &FontInfo, change: &GlyphChange) -> Result<Object, JsValue> {
    let row = Object::new();
    set(
        &row,
        "old",
        &glyph_object(old, change.old, change.matched_unicode)?,
    )?;
    set(
        &row,
        "new",
        &glyph_object(new, change.new, change.matched_unicode)?,
    )?;
    Ok(row)
}

fn glyph_object(
    font: &FontInfo,
    gid: Option<GlyphId>,
    matched_unicode: Option<char>,
) -> Result<JsValue, JsValue> {
    let Some(gid) = gid else {
        return Ok(JsValue::NULL);
    };
    let glyph = Object::new();
    set(&glyph, "gid", &JsValue::from_f64(gid.to_u32() as f64))?;
    set(&glyph, "name", &JsValue::from_str(&glyph_name(font, gid)))?;
    let codepoint = matched_unicode.or_else(|| font.id_to_unicode.get(&gid).copied());
    let codepoint = codepoint.map_or(JsValue::NULL, |ch| JsValue::from_f64(ch as u32 as f64));
    set(&glyph, "codepoint", &codepoint)?;
    Ok(glyph.into())
}

/// Flat, sorted codepoint/GID pairs. Uint32Array owns a copy of the WASM data.
#[wasm_bindgen]
pub fn font_map_wasm(data: &[u8]) -> Result<js_sys::Uint32Array, JsValue> {
    console_error_panic_hook::set_once();
    let font =
        skrifa::font::FontRef::new(data).map_err(|error| JsValue::from_str(&error.to_string()))?;
    let pairs = crate::font_map::unicode_mappings(&font)
        .map_err(|error| JsValue::from_str(&error.to_string()))?;
    Ok(js_sys::Uint32Array::from(pairs.as_slice()))
}
