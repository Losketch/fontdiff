use crate::{FontDiff, FontInfo};
use read_fonts::types::GlyphId;
use std::collections::{HashMap, HashSet};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum ChangeKind {
    Modified,
    Changed,
    Renamed,
    Added,
    Removed,
}

#[cfg(target_arch = "wasm32")]
impl ChangeKind {
    pub(crate) fn key(self) -> &'static str {
        match self {
            Self::Modified => "modified",
            Self::Changed => "changed",
            Self::Renamed => "renamed",
            Self::Added => "added",
            Self::Removed => "removed",
        }
    }
}

#[derive(Clone, Copy, Debug)]
pub(crate) struct GlyphChange {
    pub kind: ChangeKind,
    pub old: Option<GlyphId>,
    pub new: Option<GlyphId>,
    #[cfg_attr(not(any(target_arch = "wasm32", test)), allow(dead_code))]
    pub matched_unicode: Option<char>,
}

pub fn diff_fonts(font_a: &FontInfo, font_b: &FontInfo) -> FontDiff {
    summarize_changes(font_a, font_b, &diff_glyphs(font_a, font_b))
}

pub(crate) fn diff_glyphs(font_a: &FontInfo, font_b: &FontInfo) -> Vec<GlyphChange> {
    let mut result = Vec::new();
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
        record_pair(&mut result, font_a, gid_a, font_b, gid_b, Some(unicode));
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
            record_pair(&mut result, font_a, gid_a, font_b, gid_b, None);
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
                result.push(GlyphChange {
                    kind: ChangeKind::Renamed,
                    old: Some(gid_a),
                    new: Some(gid_b),
                    matched_unicode: None,
                });
            }
            processed_b.insert(gid_b);
        } else {
            result.push(GlyphChange {
                kind: ChangeKind::Removed,
                old: Some(gid_a),
                new: None,
                matched_unicode: None,
            });
        }
    }

    result.extend(
        font_b
            .glyph_ids
            .iter()
            .filter(|gid| !processed_b.contains(gid))
            .map(|&gid| GlyphChange {
                kind: ChangeKind::Added,
                old: None,
                new: Some(gid),
                matched_unicode: None,
            }),
    );

    result
}

pub(crate) fn summarize_changes(
    font_a: &FontInfo,
    font_b: &FontInfo,
    changes: &[GlyphChange],
) -> FontDiff {
    let mut result = FontDiff::default();
    for change in changes {
        let old = || glyph_name(font_a, change.old.expect("change has baseline glyph"));
        let new = || glyph_name(font_b, change.new.expect("change has target glyph"));
        match change.kind {
            ChangeKind::Added => result.added.push(new()),
            ChangeKind::Removed => result.removed.push(old()),
            ChangeKind::Changed => result.changed.push(old()),
            ChangeKind::Renamed => result.renamed.push((old(), new())),
            ChangeKind::Modified => result.modified.push((old(), new())),
        }
    }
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
    result: &mut Vec<GlyphChange>,
    font_a: &FontInfo,
    gid_a: GlyphId,
    font_b: &FontInfo,
    gid_b: GlyphId,
    matched_unicode: Option<char>,
) {
    let name_a = glyph_name(font_a, gid_a);
    let name_b = glyph_name(font_b, gid_b);
    let kind = match (name_a == name_b, same_shape(font_a, gid_a, font_b, gid_b)) {
        (true, false) => ChangeKind::Changed,
        (false, true) => ChangeKind::Renamed,
        (false, false) => ChangeKind::Modified,
        (true, true) => return,
    };
    result.push(GlyphChange {
        kind,
        old: Some(gid_a),
        new: Some(gid_b),
        matched_unicode,
    });
}

pub(crate) fn glyph_name(font: &FontInfo, gid: GlyphId) -> String {
    font.id_to_name
        .get(&gid)
        .cloned()
        .unwrap_or_else(|| format!("gid{}", gid.to_u32()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn font(names: &[(u32, &str)], mappings: &[(char, u32)]) -> FontInfo {
        let mut font = FontInfo {
            glyph_ids: names.iter().map(|(gid, _)| GlyphId::new(*gid)).collect(),
            name_to_id: names
                .iter()
                .map(|(gid, name)| ((*name).to_owned(), GlyphId::new(*gid)))
                .collect(),
            id_to_name: names
                .iter()
                .map(|(gid, name)| (GlyphId::new(*gid), (*name).to_owned()))
                .collect(),
            unicode_to_id: HashMap::new(),
            id_to_unicode: HashMap::new(),
            hashes: HashMap::new(),
        };
        for &(ch, gid) in mappings {
            let gid = GlyphId::new(gid);
            font.unicode_to_id.insert(ch, gid);
            font.id_to_unicode
                .entry(gid)
                .and_modify(|value| *value = (*value).min(ch))
                .or_insert(ch);
        }
        font
    }

    #[test]
    fn retains_actual_pairs_and_deduplicates_unicode_aliases() {
        let a = font(
            &[(1, "A"), (2, "unencoded"), (3, "removed")],
            &[('A', 1), ('B', 1)],
        );
        let b = font(
            &[(8, "A.alt"), (9, "unencoded"), (10, "added")],
            &[('A', 8), ('B', 8)],
        );
        let changes = diff_glyphs(&a, &b);
        assert_eq!(changes.len(), 4);
        assert_eq!(changes[0].kind, ChangeKind::Modified);
        assert_eq!(changes[0].old, Some(GlyphId::new(1)));
        assert_eq!(changes[0].new, Some(GlyphId::new(8)));
        assert_eq!(changes[0].matched_unicode, Some('A'));
        assert_eq!(changes[1].kind, ChangeKind::Changed);
        assert_eq!(changes[1].matched_unicode, None);
        let summary = summarize_changes(&a, &b, &changes);
        assert_eq!(
            summary.modified,
            vec![(String::from("A"), String::from("A.alt"))]
        );
        assert_eq!(summary.changed, vec!["unencoded"]);
        assert_eq!(summary.added, vec!["added"]);
        assert_eq!(summary.removed, vec!["removed"]);
    }

    #[test]
    fn legacy_summary_projects_renames_and_sorts_names() {
        let a = font(&[(1, "z"), (2, "a")], &[]);
        let b = font(&[(3, "Z"), (4, "A")], &[]);
        let changes = [
            GlyphChange {
                kind: ChangeKind::Renamed,
                old: Some(GlyphId::new(1)),
                new: Some(GlyphId::new(3)),
                matched_unicode: None,
            },
            GlyphChange {
                kind: ChangeKind::Renamed,
                old: Some(GlyphId::new(2)),
                new: Some(GlyphId::new(4)),
                matched_unicode: None,
            },
        ];
        let summary = summarize_changes(&a, &b, &changes);
        assert_eq!(
            summary.renamed,
            vec![
                (String::from("a"), String::from("A")),
                (String::from("z"), String::from("Z"))
            ]
        );
    }
}
