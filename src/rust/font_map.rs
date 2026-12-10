use read_fonts::{
    tables::cmap::{CmapIterLimits, CmapSubtable, PlatformId},
    TableProvider,
};
use skrifa::font::FontRef;
use std::collections::HashSet;

// Return sorted (codepoint, GID) pairs without computing outline hashes.
// Prefer the same nominal Unicode subtable as the comparison engine, then
// include characters from the remaining Unicode subtables. GID 0 is .notdef.
pub(crate) fn unicode_mappings(font: &FontRef<'_>) -> Result<Vec<u32>, read_fonts::ReadError> {
    let glyph_count = u32::from(font.maxp()?.num_glyphs());
    let Ok(cmap) = font.cmap() else {
        return Ok(Vec::new());
    };
    let limits = CmapIterLimits {
        max_char: char::MAX as u32,
        glyph_count,
    };
    let records = cmap.encoding_records();
    let preferred = cmap.best_subtable().map(|(index, _, _)| usize::from(index));
    let mut indices: Vec<_> = (0..records.len()).collect();
    if let Some(index) = preferred {
        indices.swap(0, index);
    }
    // A dense, bounded lookup avoids allocating a JS object for every character.
    let mut gids = vec![0u32; char::MAX as usize + 1];
    let mut seen = HashSet::new();
    for index in indices {
        let record = &records[index];
        let is_unicode = record.platform_id() == PlatformId::Unicode
            || (record.platform_id() == PlatformId::Windows
                && matches!(record.encoding_id(), 1 | 10));
        if !is_unicode || !seen.insert(record.subtable_offset().to_u32()) {
            continue;
        }
        let Ok(subtable) = cmap.subtable(index as u16) else {
            continue;
        };
        let mut insert = |cp: u32, gid: read_fonts::types::GlyphId| {
            let gid = gid.to_u32();
            if gid != 0
                && gid < glyph_count
                && char::from_u32(cp).is_some()
                && gids[cp as usize] == 0
            {
                gids[cp as usize] = gid;
            }
        };
        // The generic iterator does not cover the legacy format 0.
        if let CmapSubtable::Format0(table) = &subtable {
            for cp in 0..=255u32 {
                if let Some(gid) = table.map_codepoint(cp) {
                    insert(cp, gid);
                }
            }
        } else {
            for (cp, gid) in subtable.iter_with_limits(limits) {
                insert(cp, gid);
            }
        }
    }
    let mut pairs = Vec::new();
    for (cp, gid) in gids.into_iter().enumerate() {
        if gid != 0 {
            pairs.extend([cp as u32, gid]);
        }
    }
    Ok(pairs)
}

#[cfg(test)]
mod tests {
    use super::*;

    // Minimal SFNT with maxp and two Unicode format-12 subtables. The preferred
    // Windows full-repertoire subtable wins conflicts; the other contributes
    // additional codepoints, including aliases and supplementary characters.
    fn format12(groups: &[(u32, u32, u32)]) -> Vec<u8> {
        let mut table = vec![0, 12, 0, 0];
        table.extend(((16 + 12 * groups.len()) as u32).to_be_bytes());
        table.extend(0u32.to_be_bytes());
        table.extend((groups.len() as u32).to_be_bytes());
        for &(start, end, gid) in groups {
            for value in [start, end, gid] {
                table.extend(value.to_be_bytes());
            }
        }
        table
    }

    #[test]
    fn union_is_sorted_unique_and_excludes_invalid_mappings() {
        let first = format12(&[
            (65, 65, 7),
            (66, 66, 7),
            (0xD800, 0xD800, 2),
            (0x1F600, 0x1F600, 9),
        ]);
        let preferred = format12(&[
            (65, 65, 3),
            (67, 67, 0),
            (68, 68, 100),
            (0x110000, 0x110000, 1),
        ]);
        // Unicode platform 0, encoding 4, and Windows platform 3, encoding 10.
        let mut cmap = vec![0, 0, 0, 2, 0, 0, 0, 4];
        cmap.extend(20u32.to_be_bytes());
        cmap.extend([0, 3, 0, 10]);
        cmap.extend((20 + first.len() as u32).to_be_bytes());
        cmap.extend(first);
        cmap.extend(preferred);
        let maxp = [0, 0, 0x50, 0, 0, 10];
        let mut sfnt = vec![0, 1, 0, 0, 0, 2, 0, 32, 0, 1, 0, 0];
        for (tag, offset, length) in [
            (b"cmap", 44u32, cmap.len() as u32),
            (b"maxp", 44 + cmap.len() as u32, maxp.len() as u32),
        ] {
            sfnt.extend(tag);
            sfnt.extend(0u32.to_be_bytes());
            sfnt.extend(offset.to_be_bytes());
            sfnt.extend(length.to_be_bytes());
        }
        sfnt.extend(cmap);
        sfnt.extend(maxp);
        let font = FontRef::new(&sfnt).unwrap();
        assert_eq!(unicode_mappings(&font).unwrap(), [65, 3, 66, 7, 0x1F600, 9]);
    }
}
