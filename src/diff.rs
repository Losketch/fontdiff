use crate::{FontDiff, FontInfo};
use read_fonts::types::GlyphId;
use std::collections::{HashMap, HashSet};

pub fn diff_fonts(font_a: &FontInfo, font_b: &FontInfo) -> FontDiff {
    let mut result = FontDiff::default();
    let mut processed_a = HashSet::with_capacity(font_a.glyph_ids.len());
    let mut processed_b = HashSet::with_capacity(font_b.glyph_ids.len());

    let mut common_unicodes: Vec<_> = font_a
        .unicode_to_id
        .keys()
        .filter(|unicode| font_b.unicode_to_id.contains_key(unicode))
        .copied()
        .collect();
    common_unicodes.sort_unstable();

    for unicode in common_unicodes {
        let gid_a = font_a.unicode_to_id[&unicode];
        let gid_b = font_b.unicode_to_id[&unicode];
        // Multiple Unicode codepoints may refer to the same glyph. Diff
        // glyphs once, not once per cmap entry; matching is one-to-one.
        if processed_a.contains(&gid_a) || processed_b.contains(&gid_b) {
            continue;
        }
        processed_a.insert(gid_a);
        processed_b.insert(gid_b);
        record_pair(&mut result, font_a, gid_a, font_b, gid_b);
    }

    // A renamed cmap entry is not the only way to identify an existing glyph.
    // For glyphs without common Unicode, prefer a matching name even when
    // their outlines differ: this is a change, not a remove + add.
    for &gid_a in &font_a.glyph_ids {
        if processed_a.contains(&gid_a) {
            continue;
        }
        let Some(name) = font_a.id_to_name.get(&gid_a) else {
            continue;
        };
        let Some(&gid_b) = font_b.name_to_id.get(name) else {
            continue;
        };
        if processed_b.insert(gid_b) {
            processed_a.insert(gid_a);
            record_pair(&mut result, font_a, gid_a, font_b, gid_b);
        }
    }

    let mut b_by_hash = HashMap::new();
    for &gid in font_b
        .glyph_ids
        .iter()
        .filter(|gid| !processed_b.contains(gid))
    {
        if let Some(&hash) = font_b.hashes.get(&gid) {
            b_by_hash.entry(hash).or_insert_with(Vec::new).push(gid);
        }
    }

    for &gid_a in font_a
        .glyph_ids
        .iter()
        .filter(|gid| !processed_a.contains(gid))
    {
        let matched = font_a
            .hashes
            .get(&gid_a)
            .and_then(|hash| b_by_hash.get_mut(hash))
            .and_then(Vec::pop);
        if let Some(gid_b) = matched {
            // A fallback hash match with an unchanged name is not a rename.
            let name_a = glyph_name(font_a, gid_a);
            let name_b = glyph_name(font_b, gid_b);
            if name_a != name_b {
                result.renamed.push((name_a, name_b));
            }
            processed_b.insert(gid_b);
        } else {
            result.removed.push(glyph_name(font_a, gid_a));
        }
    }

    result.added.extend(
        font_b
            .glyph_ids
            .iter()
            .filter(|gid| !processed_b.contains(gid))
            .map(|&gid| glyph_name(font_b, gid)),
    );

    result.added.sort_unstable();
    result.removed.sort_unstable();
    result.changed.sort_unstable();
    result.renamed.sort_unstable();
    result.modified.sort_unstable();
    result
}


// A missing outline hash does not prove two shapes are equal. Classify such
// cases conservatively as changed rather than silently hiding differences.
fn same_shape(font_a: &FontInfo, gid_a: GlyphId, font_b: &FontInfo, gid_b: GlyphId) -> bool {
    matches!(
        (font_a.hashes.get(&gid_a), font_b.hashes.get(&gid_b)),
        (Some(old), Some(new)) if old == new
    )
}

fn record_pair(
    result: &mut FontDiff,
    font_a: &FontInfo,
    gid_a: GlyphId,
    font_b: &FontInfo,
    gid_b: GlyphId,
) {
    let name_a = glyph_name(font_a, gid_a);
    let name_b = glyph_name(font_b, gid_b);
    match (name_a == name_b, same_shape(font_a, gid_a, font_b, gid_b)) {
        (true, false) => result.changed.push(name_a),
        (false, true) => result.renamed.push((name_a, name_b)),
        (false, false) => result.modified.push((name_a, name_b)),
        (true, true) => {}
    }
}

fn glyph_name(font: &FontInfo, gid: GlyphId) -> String {
    font.id_to_name
        .get(&gid)
        .cloned()
        .unwrap_or_else(|| format!("gid{}", gid.to_u32()))
}
