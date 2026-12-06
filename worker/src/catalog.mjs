// Danh mục mẫu cảnh của bộ dựng (pack "bando") mô tả cho Claude: mã, công dụng, tham số.
// Chỉ đưa vào các mẫu nhận đủ tham số; mẫu có nội dung cố định (B-52, Bạch Đằng…) được đánh dấu "chỉ khi khớp".

export const TEMPLATES = {
  // ---- Bản đồ toạ độ thật (ưu tiên cho mọi cảnh địa lý)
  G1: { group: 'MAP', name: 'geo_map', use: 'Map of a region with real coordinates: highlighted countries, pinned places, animated attack/movement arrows. Best default for geography, campaigns, movements.', args: 'view: region name or [lonMin,latMin,lonMax,latMax]; highlight: {"<country name in Vietnamese>": "ally"|"enemy"|"neutral"|"#hex"}; markers: [{lon,lat,label,side}] (max 4); arrows: [{from:[lon,lat],to:[lon,lat],side,label}] (max 3); title (short, CAPS); zoom 0..0.3' },
  G2: { group: 'MAP', name: 'geo_focus', use: 'Camera zooms from a region into ONE exact place (city, battlefield, fortress) with radar rings and a label.', args: 'view; lon; lat; label (CAPS); title; zoomTo 1.5..3' },
  M1: { group: 'MAP', name: 'map_overview', use: 'Calm overview of Vietnam/region with a glowing hotspot. Generic establishing shot.', args: 'view' },
  M3: { group: 'MAP', name: 'map_border_morph', use: 'Border / dividing line on Vietnam map with a label.', args: 'view; label' },
  M8: { group: 'MAP', name: 'map_split_compare', use: 'Vietnam split in two halves, compare north vs south.', args: 'titleA; titleB' },
  M12: { group: 'MAP', name: 'minimap_jump', use: 'World minimap jump / transition to another theatre.', args: 'title' },
  M6: { group: 'MAP', name: 'map_units_move', use: 'Convoy/supply units moving along Vietnam (only for Vietnam logistics).', args: 'view; label', situational: true },
  M7: { group: 'MAP', name: 'map_siege', use: 'Encirclement ring closing on a target (fortress, base, city).', args: 'view; target', situational: true },
  M11: { group: 'MAP', name: 'map_population_dots', use: 'Population dots flowing (evacuation, migration) in Vietnam.', args: 'view; label', situational: true },
  // ---- Countryball
  B1: { group: 'BALL', name: 'ball_stage', use: 'Two countryballs face off on stage with a big title.', args: 'flag1; flag2; title; sub' },
  B2: { group: 'BALL', name: 'ball_dialogue', use: 'Two countryballs talking with speech bubbles (short, punchy, max 6 words each).', args: 'flag1; acc1; mood1; speech1; flag2; acc2; mood2; speech2' },
  B3: { group: 'BALL', name: 'ball_spotlight', use: 'One countryball in spotlight (a leader/state making a decision).', args: 'flag; acc; mood; name (CAPS caption)' },
  B4: { group: 'BALL', name: 'ball_council', use: 'Several balls around a negotiation table / conference.', args: 'title' },
  B5: { group: 'BALL', name: 'ball_reaction', use: 'Ball reacting in shock to a big stat.', args: 'flag; stat (CAPS, number + noun); desc' },
  B6: { group: 'BALL', name: 'ball_crowd', use: 'Crowd of the same ball (people, army, unity, mobilisation).', args: 'flag; title' },
  // ---- Dữ liệu
  D1: { group: 'DATA', name: 'stat_card', use: 'One big number counting up with label and source.', args: 'value (number only); unit; label (CAPS); source' },
  D2: { group: 'DATA', name: 'stat_grid', use: '2–4 key numbers in a grid.', args: 'title; items: [{num, label}] (2..4)' },
  D3: { group: 'DATA', name: 'versus_compare', use: 'Side A vs side B comparison bars.', args: 'title; nameA; nameB' },
  D6: { group: 'DATA', name: 'timeline_horizontal', use: 'Horizontal timeline with 3–5 milestones (dates/years).', args: 'title; milestones: ["date or year", ...] (3..5)' },
  D7: { group: 'DATA', name: 'progress_bar', use: 'Progress bar filling up (a process advancing).', args: 'label' },
  D8: { group: 'DATA', name: 'record_card', use: 'Historic record / first-ever achievement card.', args: 'title; desc' },
  D5: { group: 'DATA', name: 'icon_count', use: 'Rows of icons showing scale (hundreds of ships/troops).', args: 'title; desc', situational: true },
  // ---- Tư liệu
  A2: { group: 'ARCHIVE', name: 'newspaper', use: 'Old newspaper front page with a headline.', args: 'paper; headline; sub' },
  A3: { group: 'ARCHIVE', name: 'document_scroll', use: 'Royal edict / proclamation / old document scroll.', args: 'title; text' },
  A6: { group: 'ARCHIVE', name: 'quote_card', use: 'A real quote with its author (only real, verifiable quotes from the script).', args: 'quote; author' },
  A4: { group: 'ARCHIVE', name: 'declassified', use: 'TOP SECRET declassified file (spy/intelligence context only).', args: '(none)', situational: true },
  A5: { group: 'ARCHIVE', name: 'artifact_museum', use: 'Museum artifact on display.', args: 'name', situational: true },
  // ---- Giải thích
  E3: { group: 'EXPLAIN', name: 'cause_effect', use: 'Chain of 3 boxes: cause → event → consequence.', args: 'title; nodes: ["...","...","..."] (exactly 3, short CAPS)' },
  E4: { group: 'EXPLAIN', name: 'cross_out', use: 'A plan/strategy crossed out in red = it failed.', args: 'target (name of the failed plan)' },
  E5: { group: 'EXPLAIN', name: 'radar_scope', use: 'Radar screen sweep (detection, air defence, surveillance).', args: 'title' },
  // ---- Không khí
  F1: { group: 'MOOD', name: 'memorial', use: 'Memorial / remembrance of the fallen.', args: 'title' },
  F2: { group: 'MOOD', name: 'chalkboard', use: 'War-room chalkboard planning.', args: 'title; sub' },
  F3: { group: 'MOOD', name: 'weather_fx', use: 'Rain, fog, storm over the battlefield.', args: 'title' },
  F4: { group: 'MOOD', name: 'fire_smoke', use: 'Fire and smoke, burning battlefield.', args: 'title' },
  F5: { group: 'MOOD', name: 'explosion_beat', use: 'Explosion flash — a decisive hit / destruction (short beat).', args: 'title' },
  F6: { group: 'MOOD', name: 'silence_beat', use: 'Black silence beat with one line of text (dramatic pause).', args: 'text' },
  // ---- Chương
  C1: { group: 'CHAPTER', name: 'chapter_card', use: 'Chapter title card (start of each major part).', args: 'num (e.g. "CHƯƠNG II"); title' },
  C2: { group: 'CHAPTER', name: 'date_flip', use: 'Big year/date flipping (time jump).', args: 'year; sub' },
  C3: { group: 'CHAPTER', name: 'zoom_out_world', use: 'Zoom out to the whole world (global context).', args: 'title' },
  C4: { group: 'CHAPTER', name: 'ending_handshake', use: 'Ending: two balls reconcile, closing message.', args: 'flag1; flag2; message' },
  // ---- Ảnh AI (chỉ khi worker bật ảnh AI)
  H1: { group: 'IMAGE', name: 'ai_scene', ai: true, use: 'Full-screen cinematic AI image (people, battles, landscapes, cities, daily life) with slow camera move and lower-third title.', args: 'imgPrompt (ENGLISH, detailed, see rules); title (short); kicker (place/year); move: in|out|left|right' },
  H2: { group: 'IMAGE', name: 'ai_photo', ai: true, use: 'AI image printed as an old archival photo (polaroid, sepia) with caption — for "photos of the era", portraits of anonymous soldiers, objects.', args: 'imgPrompt (ENGLISH); caption' },
};

export const BALL_FLAGS = 'vn, us, ussr, fr, cn, laos, kh, jp, kr, kp, th, uk, de, ru, it, mn, mongol, yuan, ming, qing, song, daiviet, champa, siam, vnch, in, ph, id, my, au, nl, es, pt, nato, eu, un — or define a custom one in bible.flags';
export const MOODS = 'normal, angry, shock, confident, squint, determined, thinking';
export const ACCESSORIES = 'none, mu_coi (pith helmet), non_la (conical hat), mu_sat (steel helmet), kinh_ram (sunglasses), tai_nghe (headset), tai_nghe_radio, ong_nhom (binoculars), bang_do (map)';
export const VIEWS = 'world, eurasia, asia, sea (Southeast Asia), vn, vnNorth, china, india, japan, europe, mideast, mesopotamia, egypt, africa, americas, oceania — or a bbox [lonMin,latMin,lonMax,latMax]';
export const COUNTRY_NAMES = 'Việt Nam, Trung Quốc, Lào, Campuchia, Thái Lan, Ấn Độ, Nhật Bản, Hàn Quốc, Triều Tiên, Indonesia, Malaysia, Philippines, Myanmar, Ai Cập, Iraq, Úc, Mỹ, Nga, Pháp, Anh, Hy Lạp, Ý, Đức, Mông Cổ (other countries: English Natural Earth name, e.g. "Spain")';
export const SFX = 'whoosh_fast, whoosh_mid, whoosh_long, whoosh_reverse, impact_heavy, impact_light, boom_deep, riser_2s, riser_4s, sting_low, heartbeat, clock_tick, page_flip, typing_2s, alarm_beep, crowd_cheer, glass_shatter, rain_loop, ding_soft, thud_soft, slowmo_ring, glitch';
export const MUSIC = 'tension, mystery, curious, wonder, emotional, sad, hope, rise, triumph, resolve, dark, none';
export const ERAS = 'ancient (before 939), feudal (939–1858), colonial (1858–1945), ww (1939–1954 wars), coldwar (1954–1991), modern (after 1991)';

export const BANNED_DEFAULT = new Set(['D4', 'E1', 'E2', 'E6', 'M10', 'M5', 'M9', 'M2', 'M4', 'A1']);

/** Danh mục rút gọn gửi kèm prompt. */
export function catalogText({ images }) {
  const rows = Object.entries(TEMPLATES)
    .filter(([, t]) => images || !t.ai)
    .map(([code, t]) => `- ${code} ${t.name} [${t.group}]${t.situational ? ' (situational — only when it truly matches)' : ''}: ${t.use}\n    args: ${t.args}`);
  return rows.join('\n');
}
export const VALID = new Set(Object.keys(TEMPLATES));
